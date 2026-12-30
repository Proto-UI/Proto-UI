//! Native GPUI plain-text editing support for Proto UI `text-control` components.
//! Implements GPUI `EntityInputHandler` (IME composition, UTF-16 selection, keyboard
//! editing, clipboard, blur commit, controlled value authority with composition deferral,
//! `maxLength`, `readOnly`/`disabled` gating, `resetValue`, and AccessKit text properties).
use gpui::{accesskit as ak, *};
use std::{
    cell::{Cell, RefCell},
    ops::Range,
    panic::Location,
    rc::Rc,
};

/// Normalized UTF-16 selection facts reported in `TextEditFacts.selection`.
#[derive(Clone, Debug, PartialEq)]
pub struct ProtoTextSelection {
    pub start: f64,
    pub end: f64,
    pub direction: &'static str,
}

/// Normalized portable editing facts emitted to a component's `onEdit` action.
#[derive(Clone, Debug, PartialEq)]
pub struct ProtoTextEditFacts {
    pub kind: &'static str,
    pub value: String,
    pub composing: bool,
    pub data: Option<String>,
    pub input_type: Option<String>,
    pub selection: Option<ProtoTextSelection>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct TextInputHints {
    pub name: String,
    pub auto_complete: String,
    pub input_mode: String,
    pub cols: Option<usize>,
    pub wrap: String,
}

/// 应用按当前窗口解析宿主 ID，并为聚焦的编辑器提供平台键盘和自动填充提示。
pub struct TextInputHost {
    pub resolve_text: fn(&Window, &App, &str) -> Option<String>,
    pub configure: fn(&Window, &App, &FocusHandle, &TextInputHints),
}
impl Global for TextInputHost {}

thread_local! {
    /// The editor the virtual keyboard was last asked for.
    static KEYBOARD_FOR: Cell<Option<EntityId>> = const { Cell::new(None) };
}

/// Whether the keyboard has to be asked for. A repaint of the same editor does not bring back a
/// keyboard that the user put away.
fn takes_keyboard(editor: EntityId) -> bool {
    KEYBOARD_FOR.replace(Some(editor)) != Some(editor)
}

/// Whether the keyboard goes with this editor. It stays when another editor has asked for it.
fn leaves_keyboard(editor: EntityId) -> bool {
    let held = KEYBOARD_FOR.get() == Some(editor);
    if held {
        KEYBOARD_FOR.set(None);
    }
    held
}

/// Reactive configuration synchronized from the owning component's props and state.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ProtoTextConfig {
    pub multiline: bool,
    pub value: Option<String>,
    pub default_value: String,
    pub disabled: bool,
    pub read_only: bool,
    pub placeholder: String,
    pub required: bool,
    pub max_length: Option<usize>,
    pub hints: TextInputHints,
    pub min_length: Option<usize>,
    pub labelled_by: String,
    pub described_by: String,
    pub enter_key_hint: String,
    pub rows: Option<usize>,
}

/// Normalize `maxLength`: preserve `0`, drop negative or non-finite values.
pub fn normalize_max_length(value: f64) -> Option<usize> {
    if !value.is_finite() || value < 0.0 {
        None
    } else {
        Some(value.trunc() as usize)
    }
}

/// Normalize multiline `rows`: drop non-finite or values `< 1`.
pub fn normalize_rows(value: f64) -> Option<usize> {
    if !value.is_finite() || value < 1.0 {
        None
    } else {
        Some(value.trunc() as usize)
    }
}

/// Canonicalize CR/LF line endings to LF; strip LF in single-line mode (`C-TEXT-CONTROL-0001-I`).
pub fn canonicalize_text(text: &str, multiline: bool) -> String {
    let lf = text.replace("\r\n", "\n").replace('\r', "\n");
    if multiline {
        lf
    } else {
        lf.replace('\n', "")
    }
}

fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}

fn snap_char_boundary(text: &str, offset: usize) -> usize {
    let mut idx = offset.min(text.len());
    while idx > 0 && !text.is_char_boundary(idx) {
        idx -= 1;
    }
    idx
}

fn offset_to_utf16(text: &str, byte_offset: usize) -> usize {
    let idx = snap_char_boundary(text, byte_offset);
    utf16_len(&text[..idx])
}

fn offset_from_utf16(text: &str, utf16_offset: usize) -> usize {
    let mut u16_pos = 0;
    for (byte_idx, ch) in text.char_indices() {
        if u16_pos >= utf16_offset {
            return byte_idx;
        }
        u16_pos += ch.len_utf16();
    }
    text.len()
}

fn range_to_utf16(text: &str, range: &Range<usize>) -> Range<usize> {
    offset_to_utf16(text, range.start)..offset_to_utf16(text, range.end)
}

fn range_from_utf16(text: &str, range: &Range<usize>) -> Range<usize> {
    let start = offset_from_utf16(text, range.start);
    let end = offset_from_utf16(text, range.end);
    if start <= end {
        start..end
    } else {
        end..start
    }
}

fn prev_char_boundary(text: &str, byte_offset: usize) -> usize {
    let idx = snap_char_boundary(text, byte_offset);
    if idx == 0 {
        return 0;
    }
    text[..idx]
        .char_indices()
        .next_back()
        .map_or(0, |(pos, _)| pos)
}

fn next_char_boundary(text: &str, byte_offset: usize) -> usize {
    let idx = snap_char_boundary(text, byte_offset);
    if idx >= text.len() {
        return text.len();
    }
    text[idx..]
        .chars()
        .next()
        .map_or(text.len(), |ch| idx + ch.len_utf8())
}

fn truncate_to_utf16_budget(insert: &str, budget_utf16: usize) -> &str {
    if budget_utf16 == 0 {
        return "";
    }
    let mut used = 0;
    for (byte_idx, ch) in insert.char_indices() {
        let len = ch.len_utf16();
        if used + len > budget_utf16 {
            return &insert[..byte_idx];
        }
        used += len;
    }
    insert
}

fn map_enter_key_hint(hint: &str) -> TextInputAction {
    match hint {
        "enter" => TextInputAction::Enter,
        "done" => TextInputAction::Done,
        "go" => TextInputAction::Go,
        "next" => TextInputAction::Next,
        "previous" => TextInputAction::Previous,
        "search" => TextInputAction::Search,
        "send" => TextInputAction::Send,
        _ => TextInputAction::Unspecified,
    }
}

fn input_type_for_diff(removed: &str, inserted: &str) -> &'static str {
    if inserted.is_empty() && removed.is_empty() {
        "insertText"
    } else if inserted.is_empty() {
        "deleteContentBackward"
    } else if removed.is_empty() {
        "insertText"
    } else {
        "insertReplacementText"
    }
}

/// A letter, a digit, an underscore, or a mark that is drawn on the letter before it.
fn is_word_char(ch: char) -> bool {
    ch.is_alphanumeric()
        || ch == '_'
        || matches!(ch,
            '\u{300}'..='\u{36f}'
                | '\u{483}'..='\u{489}'
                | '\u{591}'..='\u{5bd}'
                | '\u{610}'..='\u{61a}'
                | '\u{64b}'..='\u{65f}'
                | '\u{93c}'
                | '\u{94d}'
                | '\u{e31}'..='\u{e3a}'
                | '\u{e47}'..='\u{e4e}'
                | '\u{1ab0}'..='\u{1aff}'
                | '\u{1dc0}'..='\u{1dff}'
                | '\u{200c}'..='\u{200d}'
                | '\u{20d0}'..='\u{20ff}'
                | '\u{3099}'..='\u{309a}'
                | '\u{fe00}'..='\u{fe0f}'
                | '\u{fe20}'..='\u{fe2f}')
}

/// The index of the drawn row that holds `offset`. An offset between two rows of a line that wraps
/// is at the end of the first if it `ends_row`, and else at the start of the second.
fn row_at<'a>(
    mut rows: impl DoubleEndedIterator<Item = &'a Range<usize>> + ExactSizeIterator,
    offset: usize,
    ends_row: bool,
) -> Option<usize> {
    rows.rposition(|row| row.start < offset || (row.start == offset && !ends_row))
}

/// The word that holds `offset`, or the run of spaces or marks there.
fn word_range(text: &str, offset: usize) -> Range<usize> {
    let class = |ch: char| {
        if ch.is_whitespace() {
            0
        } else if is_word_char(ch) {
            1
        } else {
            2
        }
    };
    let offset = snap_char_boundary(text, offset);
    let Some(ch) = text[offset..]
        .chars()
        .next()
        .or_else(|| text[..offset].chars().next_back())
    else {
        return offset..offset;
    };
    let same = |other: char| class(other) == class(ch) && (other == '\n') == (ch == '\n');
    let start = text[..offset]
        .char_indices()
        .rev()
        .take_while(|(_, other)| same(*other))
        .last()
        .map_or(offset, |(index, _)| index);
    let end = text[offset..]
        .char_indices()
        .find(|(_, other)| !same(*other))
        .map_or(text.len(), |(index, _)| offset + index);
    start..end
}

/// The start of the word at or before `offset`.
fn word_start_before(text: &str, offset: usize) -> usize {
    let offset = snap_char_boundary(text, offset);
    let head = text[..offset].trim_end_matches(|ch| !is_word_char(ch));
    head.trim_end_matches(is_word_char).len()
}

/// The end of the word at or after `offset`.
fn word_end_after(text: &str, offset: usize) -> usize {
    let offset = snap_char_boundary(text, offset);
    let tail = text[offset..].trim_start_matches(|ch| !is_word_char(ch));
    text.len() - tail.trim_start_matches(is_word_char).len()
}

/// How far a key moves the caret or deletes.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Reach {
    Character,
    Word,
    Line,
}

impl Reach {
    /// The keys of the platform: Option and Command on macOS, Control elsewhere.
    fn of(mods: &Modifiers, mac: bool) -> Option<Self> {
        match (mac, mods.control, mods.alt, mods.platform) {
            (_, false, false, false) => Some(Self::Character),
            (true, false, true, false) | (false, true, false, false) => Some(Self::Word),
            (true, false, false, true) => Some(Self::Line),
            _ => None,
        }
    }
}

/// Colours of the selection and the caret where an application has its own.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TextControlColors {
    pub selection: Hsla,
    pub caret: Hsla,
}
impl Global for TextControlColors {}

const HISTORY_LIMIT: usize = 200;

#[derive(Clone, Debug, PartialEq)]
struct HistoryEntry {
    text: String,
    selected_range: Range<usize>,
    selection_reversed: bool,
}

/// Edits that can be taken back. A run of typed characters is one step, and so is a composition.
#[derive(Default)]
struct History {
    undo: Vec<HistoryEntry>,
    redo: Vec<HistoryEntry>,
    /// What could be done again before a composition began. It comes back if that changes nothing.
    held_redo: Vec<HistoryEntry>,
    /// Where the caret was left by typing that the next typed character continues.
    typing_at: Option<usize>,
}

/// What a drag of the pointer extends the selection by.
#[derive(Clone, Debug, PartialEq)]
struct Drag {
    anchor: Range<usize>,
    words: bool,
}

type EditCallback = Rc<dyn Fn(ProtoTextEditFacts, &mut App)>;
type NotifyCallback = Rc<dyn Fn(&mut App)>;

struct LaidOutLine {
    byte_range: Range<usize>,
    shaped: ShapedLine,
}

struct Inner {
    controlled: bool,
    multiline: bool,
    text: String,
    owner_text: String,
    default_value: String,
    pending_text: Option<String>,
    disabled: bool,
    read_only: bool,
    placeholder: String,
    required: bool,
    max_length: Option<usize>,
    hints: TextInputHints,
    min_length: Option<usize>,
    labelled_by: String,
    described_by: String,
    enter_key_hint: String,
    rows: Option<usize>,
    selected_range: Range<usize>,
    selection_reversed: bool,
    /// The caret stands between two rows of a line that wraps, and shows at the end of the first.
    ends_row: bool,
    marked_range: Option<Range<usize>>,
    dirty: bool,
    disposed: bool,
    lease_epoch: u64,
    edit_generation: u64,
    in_edit_callback: bool,
    callback_owner_text: Option<String>,
    on_edit: Option<EditCallback>,
    owner_notify: Option<NotifyCallback>,
    blur_sub: Option<(AnyWindowHandle, Subscription)>,
    /// How an editor that goes away reaches the window it was shown in.
    app: Option<AsyncApp>,
    last_lines: Vec<LaidOutLine>,
    last_line_height: Pixels,
    last_bounds: Option<Bounds<Pixels>>,
    scroll: Point<Pixels>,
    history: History,
    drag: Option<Drag>,
    /// The accessible node that carries the text, while assistive technology is listening.
    run_id: Option<ak::NodeId>,
}

impl Inner {
    fn history_entry(&self) -> HistoryEntry {
        HistoryEntry {
            text: self.text.clone(),
            selected_range: self.selected_range.clone(),
            selection_reversed: self.selection_reversed,
        }
    }

    /// Record the text before an edit. `typed` is where a typed character goes.
    fn record_history(&mut self, before: HistoryEntry, typed: Option<Range<usize>>) {
        let continues = typed
            .as_ref()
            .is_some_and(|range| self.history.typing_at == Some(range.start));
        self.history.held_redo = std::mem::take(&mut self.history.redo);
        self.history.typing_at = typed.map(|range| range.end);
        if continues && !self.history.undo.is_empty() {
            return;
        }
        if self.history.undo.len() == HISTORY_LIMIT {
            self.history.undo.remove(0);
        }
        self.history.undo.push(before);
    }

    /// A composition that left the text as it was is not a step.
    fn drop_empty_step(&mut self) {
        if self
            .history
            .undo
            .last()
            .is_some_and(|step| step.text == self.text)
        {
            self.history.undo.pop();
            self.history.redo = std::mem::take(&mut self.history.held_redo);
        }
        self.history.held_redo.clear();
    }

    fn step_history(&mut self, back: bool) -> Vec<ProtoTextEditFacts> {
        // A composition can also end without another edit, as when focus moves away.
        self.drop_empty_step();
        let next = if back {
            self.history.undo.pop()
        } else {
            self.history.redo.pop()
        };
        let Some(next) = next else {
            return Vec::new();
        };
        let current = self.history_entry();
        if back {
            self.history.redo.push(current);
        } else {
            self.history.undo.push(current);
        }
        self.history.typing_at = None;
        self.text = next.text;
        self.selected_range = next.selected_range;
        self.selection_reversed = next.selection_reversed;
        self.ends_row = false;
        self.dirty = true;
        self.edit_generation += 1;
        let input_type = if back { "historyUndo" } else { "historyRedo" };
        vec![self.make_facts("input", None, Some(input_type.into()))]
    }

    /// Extend the selection to the pointer.
    fn drag_to(&mut self, position: Point<Pixels>) -> bool {
        let Some(drag) = self.drag.clone() else {
            return false;
        };
        let offset = self.point_to_byte_offset(position);
        let head = if drag.words {
            word_range(&self.text, offset)
        } else {
            offset..offset
        };
        if head.start < drag.anchor.start {
            self.set_selection_offsets(drag.anchor.end, head.start)
        } else {
            self.set_selection_offsets(drag.anchor.start, head.end.max(drag.anchor.end))
        }
    }

    fn write_accessibility(&self, node: &mut ak::Node) {
        if !self.disabled
            && !self.read_only
            && ((self.required && self.text.is_empty())
                || (!self.text.is_empty()
                    && self.min_length.is_some_and(|n| utf16_len(&self.text) < n)))
        {
            node.set_invalid(ak::Invalid::True);
        }
        node.set_value(self.text.clone());
        if !self.placeholder.is_empty() {
            node.set_placeholder(self.placeholder.clone());
        }
        if self.disabled {
            node.set_disabled();
        }
        if self.read_only {
            node.set_read_only();
        }
        if self.required {
            node.set_required();
        }
    }

    fn new(config: ProtoTextConfig) -> Self {
        let multiline = config.multiline;
        let controlled = config.value.is_some();
        let default_value = canonicalize_text(&config.default_value, multiline);
        let owner_text = config
            .value
            .as_deref()
            .map(|v| canonicalize_text(v, multiline))
            .unwrap_or_default();
        let text = if controlled {
            owner_text.clone()
        } else {
            default_value.clone()
        };
        let end = text.len();
        Self {
            controlled,
            multiline,
            text,
            owner_text,
            default_value,
            pending_text: None,
            disabled: config.disabled,
            read_only: config.read_only,
            placeholder: config.placeholder,
            required: config.required,
            max_length: config.max_length,
            hints: config.hints,
            min_length: config.min_length,
            labelled_by: config.labelled_by,
            described_by: config.described_by,
            enter_key_hint: config.enter_key_hint,
            rows: config.rows,
            selected_range: end..end,
            selection_reversed: false,
            ends_row: false,
            marked_range: None,
            dirty: false,
            disposed: false,
            lease_epoch: 1,
            edit_generation: 1,
            in_edit_callback: false,
            callback_owner_text: None,
            on_edit: None,
            owner_notify: None,
            blur_sub: None,
            app: None,
            last_lines: Vec::new(),
            last_line_height: px(20.0),
            last_bounds: None,
            scroll: Point::default(),
            history: History::default(),
            drag: None,
            run_id: None,
        }
    }

    fn is_composing(&self) -> bool {
        self.marked_range.is_some()
    }

    fn caret_offset(&self) -> usize {
        if self.selection_reversed {
            self.selected_range.start
        } else {
            self.selected_range.end
        }
    }

    fn anchor_offset(&self) -> usize {
        if self.selection_reversed {
            self.selected_range.end
        } else {
            self.selected_range.start
        }
    }

    fn set_selection_offsets(&mut self, anchor: usize, head: usize) -> bool {
        self.ends_row = false;
        let anchor = snap_char_boundary(&self.text, anchor.min(self.text.len()));
        let head = snap_char_boundary(&self.text, head.min(self.text.len()));
        let (next_range, next_reversed) = if head < anchor {
            (head..anchor, true)
        } else {
            (anchor..head, false)
        };
        if next_range == self.selected_range && next_reversed == self.selection_reversed {
            return false;
        }
        self.selected_range = next_range;
        self.selection_reversed = next_reversed;
        // Typing goes on as a step of its own, even from the same place.
        self.history.typing_at = None;
        true
    }

    fn selection_facts(&self) -> ProtoTextSelection {
        let u16 = range_to_utf16(&self.text, &self.selected_range);
        let direction = if u16.start == u16.end {
            "none"
        } else if self.selection_reversed {
            "backward"
        } else {
            "forward"
        };
        ProtoTextSelection {
            start: u16.start as f64,
            end: u16.end as f64,
            direction,
        }
    }

    fn make_facts(
        &self,
        kind: &'static str,
        data: Option<String>,
        input_type: Option<String>,
    ) -> ProtoTextEditFacts {
        ProtoTextEditFacts {
            kind,
            value: self.text.clone(),
            composing: self.is_composing(),
            data,
            input_type,
            selection: Some(self.selection_facts()),
        }
    }

    fn apply_owner_text_now(&mut self, next: String) -> bool {
        if self.text == next && self.marked_range.is_none() {
            return false;
        }
        // The owner wrote another text: what came before it is not the user's to bring back.
        self.history = History::default();
        self.drag = None;
        let selection = range_to_utf16(&self.text, &self.selected_range);
        self.selected_range = range_from_utf16(&next, &selection);
        self.selection_reversed &= !self.selected_range.is_empty();
        self.ends_row = false;
        self.text = next;
        self.marked_range = None;
        true
    }

    fn line_start_end(&self, byte_offset: usize) -> (usize, usize) {
        let offset = snap_char_boundary(&self.text, byte_offset);
        let start = self.text[..offset].rfind('\n').map_or(0, |idx| idx + 1);
        let end = self.text[offset..]
            .find('\n')
            .map_or(self.text.len(), |idx| offset + idx);
        (start, end)
    }

    /// The row as it is drawn, where a long line continues on the next row.
    fn row_start_end(&self, byte_offset: usize) -> (usize, usize) {
        let (start, end) = self.line_start_end(byte_offset);
        let rows = || self.last_lines.iter().map(|line| &line.byte_range);
        // Rows of another text than this one say nothing about it.
        let current = rows()
            .next_back()
            .is_some_and(|row| row.end == self.text.len());
        let ends_row = self.ends_row && byte_offset == self.caret_offset();
        let row = row_at(rows(), byte_offset, ends_row).filter(|_| current);
        match row.and_then(|row| rows().nth(row)) {
            Some(row) => (
                snap_char_boundary(&self.text, row.start.max(start)),
                snap_char_boundary(&self.text, row.end.clamp(start, end)),
            ),
            None => (start, end),
        }
    }

    /// Where the caret stands at the end of its row, and whether the row goes on after it. The
    /// space that ends a wrapped row is not drawn within it, so the caret stays before that space.
    fn caret_at_row_end(&self) -> (usize, bool) {
        let offset = self.caret_offset();
        let (start, end) = self.row_start_end(offset);
        let wraps = end < self.line_start_end(offset).1;
        if wraps && self.text[start..end].ends_with(char::is_whitespace) {
            (prev_char_boundary(&self.text, end), false)
        } else {
            (end, wraps)
        }
    }

    fn reach_back(&self, offset: usize, reach: Reach) -> usize {
        match reach {
            Reach::Character => prev_char_boundary(&self.text, offset),
            Reach::Word => word_start_before(&self.text, offset),
            Reach::Line => self.row_start_end(offset).0,
        }
    }

    fn reach_ahead(&self, offset: usize, reach: Reach) -> usize {
        match reach {
            Reach::Character => next_char_boundary(&self.text, offset),
            Reach::Word => word_end_after(&self.text, offset),
            Reach::Line => self.row_start_end(offset).1,
        }
    }

    fn move_vertical(&self, byte_offset: usize, down: bool) -> usize {
        let offset = snap_char_boundary(&self.text, byte_offset);
        let (line_start, line_end) = self.line_start_end(offset);
        let col_u16 = utf16_len(&self.text[line_start..offset]);
        if down {
            if line_end >= self.text.len() {
                return self.text.len();
            }
            let next_start = line_end + 1;
            let next_end = self.text[next_start..]
                .find('\n')
                .map_or(self.text.len(), |idx| next_start + idx);
            next_start + offset_from_utf16(&self.text[next_start..next_end], col_u16)
        } else {
            if line_start == 0 {
                return 0;
            }
            let prev_end = line_start - 1;
            let prev_start = self.text[..prev_end].rfind('\n').map_or(0, |idx| idx + 1);
            prev_start + offset_from_utf16(&self.text[prev_start..prev_end], col_u16)
        }
    }

    fn apply_user_replacement(
        &mut self,
        replace_range: Range<usize>,
        raw_insert: &str,
        explicit_input_type: Option<&'static str>,
        enforce_max_length: bool,
    ) -> Vec<ProtoTextEditFacts> {
        let start = snap_char_boundary(&self.text, replace_range.start.min(self.text.len()));
        let end = snap_char_boundary(&self.text, replace_range.end.min(self.text.len()));
        let range = if start <= end { start..end } else { end..start };

        let canonical_insert = canonicalize_text(raw_insert, self.multiline);
        let insert_slice = if enforce_max_length {
            if let Some(limit) = self.max_length {
                let kept_u16 =
                    utf16_len(&self.text[..range.start]) + utf16_len(&self.text[range.end..]);
                let budget = limit.saturating_sub(kept_u16);
                truncate_to_utf16_budget(&canonical_insert, budget)
            } else {
                canonical_insert.as_str()
            }
        } else {
            canonical_insert.as_str()
        };

        let was_composing = self.marked_range.take().is_some();
        let entry = self.history_entry();
        let removed = self.text[range.clone()].to_owned();
        let before = self.text.clone();
        self.text.replace_range(range.clone(), insert_slice);
        let new_caret = range.start + insert_slice.len();
        let prev_sel = self.selected_range.clone();
        let prev_rev = self.selection_reversed;
        self.selected_range = new_caret..new_caret;
        self.selection_reversed = false;
        self.ends_row = false;

        let text_changed = self.text != before;
        let sel_changed = self.selected_range != prev_sel || self.selection_reversed != prev_rev;
        let mut events = Vec::new();
        let data = (!insert_slice.is_empty()).then(|| insert_slice.to_owned());

        if was_composing {
            self.edit_generation += 1;
            events.push(self.make_facts(
                "compositionEnd",
                data.clone(),
                Some("insertCompositionText".into()),
            ));
        }
        // The step of a composition was recorded when it began.
        if text_changed && !was_composing {
            let typed = explicit_input_type.is_none() && insert_slice.chars().count() == 1;
            if !removed.is_empty() {
                // What is typed over a selection begins a step, and the next characters join it.
                self.history.typing_at = None;
            }
            self.record_history(entry, typed.then_some(range.start..new_caret));
        }
        if was_composing {
            self.drop_empty_step();
        }
        if text_changed {
            self.dirty = true;
            if !was_composing {
                self.edit_generation += 1;
            }
            let input_type =
                explicit_input_type.unwrap_or_else(|| input_type_for_diff(&removed, insert_slice));
            events.push(self.make_facts("input", data, Some(input_type.into())));
        } else if !was_composing && sel_changed {
            events.push(self.make_facts("selectionChange", None, None));
        }
        events
    }

    fn apply_marked_replacement(
        &mut self,
        range_utf16: Option<Range<usize>>,
        new_text: &str,
        new_selected_range_utf16: Option<Range<usize>>,
    ) -> Vec<ProtoTextEditFacts> {
        let range = match range_utf16 {
            Some(r) => range_from_utf16(&self.text, &r),
            None => self
                .marked_range
                .clone()
                .unwrap_or_else(|| self.selected_range.clone()),
        };
        let start = snap_char_boundary(&self.text, range.start.min(self.text.len()));
        let end = snap_char_boundary(&self.text, range.end.min(self.text.len()));
        let range = if start <= end { start..end } else { end..start };

        let was_composing = self.marked_range.is_some();
        if !was_composing {
            let entry = self.history_entry();
            self.record_history(entry, None);
        }
        let canonical = canonicalize_text(new_text, self.multiline);
        let before = self.text.clone();
        self.text.replace_range(range.clone(), &canonical);

        let inserted_end = range.start + canonical.len();
        self.marked_range = if canonical.is_empty() {
            None
        } else {
            Some(range.start..inserted_end)
        };

        self.ends_row = false;
        if let Some(rel_u16) = new_selected_range_utf16 {
            let rel = range_from_utf16(&canonical, &rel_u16);
            self.selected_range = (range.start + rel.start)..(range.start + rel.end);
            self.selection_reversed = false;
        } else {
            self.selected_range = inserted_end..inserted_end;
            self.selection_reversed = false;
        }

        let is_composing = self.marked_range.is_some();
        if !is_composing {
            self.drop_empty_step();
        }
        let text_changed = self.text != before;
        let data = (!canonical.is_empty()).then_some(canonical);
        let mut events = Vec::new();
        self.edit_generation += 1;

        if !was_composing && is_composing {
            events.push(self.make_facts(
                "compositionStart",
                data.clone(),
                Some("insertCompositionText".into()),
            ));
        } else if was_composing && is_composing {
            events.push(self.make_facts(
                "compositionUpdate",
                data.clone(),
                Some("insertCompositionText".into()),
            ));
        } else if was_composing && !is_composing {
            events.push(self.make_facts(
                "compositionEnd",
                data.clone(),
                Some("insertCompositionText".into()),
            ));
        }

        if text_changed {
            self.dirty = true;
            let input_type = if is_composing {
                "insertCompositionText"
            } else if was_composing {
                "deleteCompositionText"
            } else {
                "insertText"
            };
            events.push(self.make_facts("input", data, Some(input_type.into())));
        }
        events
    }

    fn point_to_byte_offset(&self, point: Point<Pixels>) -> usize {
        let Some(bounds) = self.last_bounds else {
            return self.text.len();
        };
        if self.last_lines.is_empty() {
            return self.text.len();
        }
        let line_height = self.last_line_height.max(px(1.0));
        let rel_y = (point.y - bounds.origin.y).max(px(0.0));
        let line_idx = ((rel_y / line_height).floor() as usize).min(self.last_lines.len() - 1);
        let line = &self.last_lines[line_idx];
        let rel_x = (point.x - bounds.origin.x).max(px(0.0));
        let local_idx = line.shaped.closest_index_for_x(rel_x);
        snap_char_boundary(
            &self.text,
            (line.byte_range.start + local_idx).min(line.byte_range.end),
        )
    }

    fn bounds_for_byte_range(
        &self,
        range: Range<usize>,
        element_bounds: Bounds<Pixels>,
    ) -> Bounds<Pixels> {
        let line_height = self.last_line_height.max(px(1.0));
        let element_bounds = self.last_bounds.unwrap_or(element_bounds);
        for (line_idx, line) in self.last_lines.iter().enumerate().rev() {
            if range.start >= line.byte_range.start && range.start <= line.byte_range.end {
                let start_local = range.start - line.byte_range.start;
                let end_local = range.end.min(line.byte_range.end) - line.byte_range.start;
                let start_x = line.shaped.x_for_index(start_local);
                let end_x = line.shaped.x_for_index(end_local);
                let y = element_bounds.origin.y + line_height * (line_idx as f32);
                return Bounds::from_corners(
                    point(element_bounds.origin.x + start_x, y),
                    point(
                        element_bounds.origin.x + end_x.max(start_x + px(1.0)),
                        y + line_height,
                    ),
                );
            }
        }
        Bounds::new(element_bounds.origin, size(px(1.0), line_height))
    }
}

/// GPUI entity that implements [`EntityInputHandler`] for native IME and text services.
pub struct ProtoTextState {
    inner: Rc<RefCell<Inner>>,
}

impl ProtoTextState {
    /// Change the selection and report it, unless the control is retired or disabled.
    fn change_selection(&self, change: impl FnOnce(&mut Inner) -> bool, cx: &mut Context<Self>) {
        let events = {
            let mut inner = self.inner.borrow_mut();
            if inner.disposed || inner.disabled || !change(&mut inner) {
                return;
            }
            inner.history.typing_at = None;
            vec![inner.make_facts("selectionChange", None, None)]
        };
        self.dispatch_events(events, cx);
    }

    fn select_characters(&self, anchor: usize, focus: usize, cx: &mut Context<Self>) {
        self.change_selection(
            |inner| {
                let offset = |index: usize| {
                    let found = inner.text.char_indices().nth(index);
                    found.map_or(inner.text.len(), |(offset, _)| offset)
                };
                let (anchor, focus) = (offset(anchor), offset(focus));
                inner.set_selection_offsets(anchor, focus)
            },
            cx,
        );
    }

    fn dispatch_events(&self, events: Vec<ProtoTextEditFacts>, cx: &mut Context<Self>) {
        if events.is_empty() {
            return;
        }
        let (on_edit, owner_text_snapshot, should_restore_after) = {
            let mut inner = self.inner.borrow_mut();
            if inner.disposed {
                return;
            }
            let cb = inner.on_edit.clone();
            let snapshot = inner.owner_text.clone();
            let restore = inner.controlled && !inner.is_composing();
            if cb.is_some() {
                inner.in_edit_callback = true;
                inner.callback_owner_text = Some(snapshot.clone());
            }
            (cb, snapshot, restore)
        };
        if let Some(cb) = on_edit {
            for event in events {
                let still_live = !self.inner.borrow().disposed;
                if !still_live {
                    break;
                }
                cb(event, cx);
            }
            let mut inner = self.inner.borrow_mut();
            if inner.callback_owner_text.as_deref() == Some(owner_text_snapshot.as_str()) {
                inner.callback_owner_text = None;
            }
            inner.in_edit_callback = false;
        }
        cx.notify();
        if let Some(notify) = self.inner.borrow().owner_notify.clone() {
            notify(cx);
        }
        if should_restore_after {
            schedule_restore_for(&self.inner, cx);
        }
    }
}

fn schedule_restore_for(inner_rc: &Rc<RefCell<Inner>>, cx: &mut App) {
    let (should_schedule, epoch, generation) = {
        let inner = inner_rc.borrow();
        if inner.disposed || !inner.controlled || inner.is_composing() {
            (false, 0, 0)
        } else {
            (true, inner.lease_epoch, inner.edit_generation)
        }
    };
    if !should_schedule {
        return;
    }
    let inner_rc = inner_rc.clone();
    cx.defer(move |app| {
        let notify = {
            let mut inner = inner_rc.borrow_mut();
            if inner.disposed
                || inner.lease_epoch != epoch
                || inner.edit_generation != generation
                || !inner.controlled
                || inner.is_composing()
            {
                return;
            }
            let target = inner
                .pending_text
                .take()
                .unwrap_or_else(|| inner.owner_text.clone());
            if !inner.apply_owner_text_now(target) {
                return;
            }
            inner.owner_notify.clone()
        };
        if let Some(notify) = notify {
            notify(app);
        }
    });
}

impl EntityInputHandler for ProtoTextState {
    fn text_for_range(
        &mut self,
        range_utf16: Range<usize>,
        adjusted_range: &mut Option<Range<usize>>,
        _window: &mut Window,
        _cx: &mut Context<Self>,
    ) -> Option<String> {
        let inner = self.inner.borrow();
        let range = range_from_utf16(&inner.text, &range_utf16);
        adjusted_range.replace(range_to_utf16(&inner.text, &range));
        Some(inner.text[range].to_owned())
    }

    fn selected_text_range(
        &mut self,
        ignore_disabled_input: bool,
        _window: &mut Window,
        _cx: &mut Context<Self>,
    ) -> Option<UTF16Selection> {
        let inner = self.inner.borrow();
        if !ignore_disabled_input && inner.disabled {
            return None;
        }
        Some(UTF16Selection {
            range: range_to_utf16(&inner.text, &inner.selected_range),
            reversed: inner.selection_reversed,
        })
    }

    fn marked_text_range(
        &self,
        _window: &mut Window,
        _cx: &mut Context<Self>,
    ) -> Option<Range<usize>> {
        let inner = self.inner.borrow();
        inner
            .marked_range
            .as_ref()
            .map(|r| range_to_utf16(&inner.text, r))
    }

    fn unmark_text(&mut self, _window: &mut Window, cx: &mut Context<Self>) {
        let events = {
            let mut inner = self.inner.borrow_mut();
            if inner.disposed || inner.disabled || inner.read_only {
                return;
            }
            if inner.marked_range.take().is_none() {
                return;
            }
            inner.edit_generation += 1;
            vec![inner.make_facts("compositionEnd", None, Some("insertCompositionText".into()))]
        };
        self.dispatch_events(events, cx);
    }

    fn paste(&mut self, item: ClipboardItem, window: &mut Window, cx: &mut Context<Self>) {
        let Some(text) = item.text() else {
            return;
        };
        let events = {
            let mut inner = self.inner.borrow_mut();
            if inner.disposed || inner.disabled || inner.read_only {
                return;
            }
            let range = inner
                .marked_range
                .clone()
                .unwrap_or_else(|| inner.selected_range.clone());
            inner.apply_user_replacement(range, &text, Some("insertFromPaste"), true)
        };
        let _ = window;
        self.dispatch_events(events, cx);
    }

    fn replace_text_in_range(
        &mut self,
        range_utf16: Option<Range<usize>>,
        text: &str,
        _window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let events = {
            let mut inner = self.inner.borrow_mut();
            if inner.disposed || inner.disabled || inner.read_only {
                return;
            }
            let range = match range_utf16 {
                Some(r) => range_from_utf16(&inner.text, &r),
                None => inner
                    .marked_range
                    .clone()
                    .unwrap_or_else(|| inner.selected_range.clone()),
            };
            inner.apply_user_replacement(range, text, None, true)
        };
        self.dispatch_events(events, cx);
    }

    fn replace_and_mark_text_in_range(
        &mut self,
        range_utf16: Option<Range<usize>>,
        new_text: &str,
        new_selected_range: Option<Range<usize>>,
        _window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let events = {
            let mut inner = self.inner.borrow_mut();
            if inner.disposed || inner.disabled || inner.read_only {
                return;
            }
            inner.apply_marked_replacement(range_utf16, new_text, new_selected_range)
        };
        self.dispatch_events(events, cx);
    }

    fn bounds_for_range(
        &mut self,
        range_utf16: Range<usize>,
        element_bounds: Bounds<Pixels>,
        _window: &mut Window,
        _cx: &mut Context<Self>,
    ) -> Option<Bounds<Pixels>> {
        let inner = self.inner.borrow();
        let range = range_from_utf16(&inner.text, &range_utf16);
        Some(inner.bounds_for_byte_range(range, element_bounds))
    }

    fn character_index_for_point(
        &mut self,
        point: Point<Pixels>,
        _window: &mut Window,
        _cx: &mut Context<Self>,
    ) -> Option<usize> {
        let inner = self.inner.borrow();
        let byte_idx = inner.point_to_byte_offset(point);
        Some(offset_to_utf16(&inner.text, byte_idx))
    }

    fn set_selected_text_range(
        &mut self,
        range_utf16: Range<usize>,
        _window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let events = {
            let mut inner = self.inner.borrow_mut();
            if inner.disposed || inner.disabled {
                return;
            }
            let range = range_from_utf16(&inner.text, &range_utf16);
            if !inner.set_selection_offsets(range.start, range.end) {
                return;
            }
            vec![inner.make_facts("selectionChange", None, None)]
        };
        self.dispatch_events(events, cx);
    }

    fn text_length_utf16(
        &mut self,
        _window: &mut Window,
        _cx: &mut Context<Self>,
    ) -> Option<usize> {
        Some(utf16_len(&self.inner.borrow().text))
    }

    fn accepts_text_input(&self, _window: &mut Window, _cx: &mut Context<Self>) -> bool {
        let inner = self.inner.borrow();
        !inner.disposed && !inner.disabled && !inner.read_only
    }

    fn text_input_configuration(
        &mut self,
        _window: &mut Window,
        _cx: &mut Context<Self>,
    ) -> TextInputConfiguration {
        let inner = self.inner.borrow();
        let mut config = TextInputConfiguration {
            input_action: map_enter_key_hint(&inner.enter_key_hint),
            ..Default::default()
        };
        if matches!(
            inner.hints.input_mode.as_str(),
            "email" | "url" | "tel" | "numeric" | "decimal"
        ) || inner.hints.auto_complete == "off"
        {
            config.autocorrect = false;
            config.suggestions = false;
            config.autocapitalize = Autocapitalize::None;
        }
        config
    }
}

/// Owned handle held by a compiled GPUI component for its `text-control` capability.
pub struct ProtoTextControl {
    entity: Entity<ProtoTextState>,
    inner: Rc<RefCell<Inner>>,
}

impl ProtoTextControl {
    pub fn new<T: 'static>(
        config: ProtoTextConfig,
        owner: WeakEntity<T>,
        on_edit: Option<fn(&mut T, &mut Context<T>, ProtoTextEditFacts)>,
        cx: &mut Context<T>,
    ) -> Self {
        let inner = Rc::new(RefCell::new(Inner::new(config)));
        {
            let mut state = inner.borrow_mut();
            let weak_notify = owner.clone();
            state.owner_notify = Some(Rc::new(move |app: &mut App| {
                if let Some(entity) = weak_notify.upgrade() {
                    app.notify(entity.entity_id());
                }
            }));
            if let Some(callback) = on_edit {
                state.on_edit = Some(Rc::new(move |facts, app: &mut App| {
                    if let Some(entity) = owner.upgrade() {
                        entity.update(app, |view, cx| callback(view, cx, facts));
                    }
                }));
            }
        }
        let state_inner = inner.clone();
        let entity = cx.new(|_| ProtoTextState { inner: state_inner });
        Self { entity, inner }
    }

    /// Synchronize reactive configuration from the owning component's props/state.
    /// Always updates `owner_text` so accepted IME candidates are never reverted.
    pub fn sync(&self, config: ProtoTextConfig, cx: &mut App) {
        let changed = {
            let mut inner = self.inner.borrow_mut();
            if inner.disposed {
                return;
            }
            let mut changed = false;
            inner.multiline = config.multiline;
            inner.default_value = canonicalize_text(&config.default_value, config.multiline);
            if inner.disabled != config.disabled {
                inner.disabled = config.disabled;
                changed = true;
            }
            if inner.read_only != config.read_only {
                inner.read_only = config.read_only;
                changed = true;
            }
            if inner.placeholder != config.placeholder {
                inner.placeholder = config.placeholder;
                changed = true;
            }
            if inner.required != config.required {
                inner.required = config.required;
                changed = true;
            }
            inner.max_length = config.max_length;
            inner.hints = config.hints;
            inner.min_length = config.min_length;
            inner.labelled_by = config.labelled_by;
            inner.described_by = config.described_by;
            inner.enter_key_hint = config.enter_key_hint;
            inner.rows = config.rows;

            if (inner.disabled || inner.read_only) && inner.marked_range.is_some() {
                inner.marked_range = None;
                inner.pending_text = None;
                changed = true;
            }

            // C-TEXT-CONTROL-0001-D 在挂载时确定值的归属，后续 patch 不切换模式。
            if inner.controlled {
                if let Some(value) = config.value {
                    inner.owner_text = canonicalize_text(&value, config.multiline);
                }
                let next_owner = inner.owner_text.clone();
                let defer_unchanged = inner.in_edit_callback
                    && inner.callback_owner_text.as_deref() == Some(next_owner.as_str());
                if !defer_unchanged {
                    inner.callback_owner_text = None;
                }
                if inner.is_composing() || defer_unchanged {
                    inner.pending_text = (inner.text != next_owner).then_some(next_owner);
                } else {
                    inner.pending_text = None;
                    changed |= inner.apply_owner_text_now(next_owner);
                }
            }
            changed
        };
        if changed {
            cx.notify(self.entity.entity_id());
        }
    }

    /// Execute `resetValue(value?)` per `C-TEXT-CONTROL-0001-RESET`.
    /// Returns `(accepted, reset_facts)` so the caller can dispatch `onEdit` without double-borrowing.
    pub fn reset_value(
        &self,
        value: Option<&str>,
        cx: &mut App,
    ) -> (bool, Option<ProtoTextEditFacts>) {
        let result = {
            let mut inner = self.inner.borrow_mut();
            if inner.disposed {
                return (false, None);
            }
            // Retire previous composition, pending restoration, and old callbacks.
            inner.lease_epoch += 1;
            inner.edit_generation += 1;
            inner.marked_range = None;
            inner.pending_text = None;
            inner.dirty = false;
            inner.callback_owner_text = None;

            let controlled = inner.controlled;
            let next = if controlled {
                inner.owner_text.clone()
            } else {
                match value {
                    Some(v) => canonicalize_text(v, inner.multiline),
                    None => inner.default_value.clone(),
                }
            };
            inner.text = next;
            inner.history = History::default();
            inner.drag = None;
            let end = inner.text.len();
            inner.selected_range = end..end;
            inner.selection_reversed = false;
            inner.ends_row = false;
            let facts = inner.make_facts("reset", None, None);
            (!controlled, Some(facts))
        };
        cx.notify(self.entity.entity_id());
        result
    }

    /// Select from `anchor` to `focus`, UTF-16 offsets, per `C-TEXT-CONTROL-0001-SELECT`.
    /// Returns `(accepted, facts)`, with facts for a new selection, as `reset_value` does.
    pub fn set_selection(
        &self,
        anchor: f64,
        focus: f64,
        cx: &mut App,
    ) -> (bool, Option<ProtoTextEditFacts>) {
        let facts = {
            let mut inner = self.inner.borrow_mut();
            let valid = |offset: f64| offset.is_finite() && offset >= 0.0 && offset.fract() == 0.0;
            if inner.disposed || inner.is_composing() || !valid(anchor) || !valid(focus) {
                return (false, None);
            }
            let anchor = offset_from_utf16(&inner.text, anchor as usize);
            let focus = offset_from_utf16(&inner.text, focus as usize);
            if !inner.set_selection_offsets(anchor, focus) {
                return (true, None);
            }
            inner.history.typing_at = None;
            inner.make_facts("selectionChange", None, None)
        };
        cx.notify(self.entity.entity_id());
        (true, Some(facts))
    }

    /// Register a window blur watcher so losing focus commits a dirty `change` event.
    pub fn watch_blur<T: 'static>(
        &self,
        handle: &FocusHandle,
        window: &mut Window,
        cx: &mut Context<T>,
        on_blur: fn(&mut T, &mut Context<T>),
    ) {
        let shown_in = window.window_handle();
        let editor = self.entity.entity_id();
        let editable = {
            let inner = self.inner.borrow();
            !inner.disabled && !inner.read_only && inner.hints.input_mode != "none"
        };
        // A dialog or a gesture on something else can bring the focus here without a press.
        if editable
            && handle.is_focused(window)
            && window.is_window_active()
            && takes_keyboard(editor)
        {
            window.request_virtual_keyboard();
        }
        if let Some(host) = cx
            .try_global::<TextInputHost>()
            .filter(|_| handle.is_focused(window))
        {
            let inner = self.inner.borrow();
            if !inner.disabled && !inner.read_only {
                (host.configure)(window, cx, handle, &inner.hints);
            }
        }
        if self
            .inner
            .borrow()
            .blur_sub
            .as_ref()
            .is_some_and(|(win, _)| *win == shown_in)
        {
            return;
        }
        let sub = cx.on_blur(handle, window, move |_, window, cx| {
            if leaves_keyboard(editor) {
                window.dismiss_virtual_keyboard();
            }
            cx.defer_in(window, move |view, _window, cx| on_blur(view, cx));
        });
        let mut inner = self.inner.borrow_mut();
        inner.blur_sub = Some((shown_in, sub));
        inner.app = Some(cx.to_async());
    }

    /// Produce blur events (`compositionEnd` if composing, `change` if dirty).
    pub fn handle_blur(&self, cx: &mut App) -> Vec<ProtoTextEditFacts> {
        let events = {
            let mut inner = self.inner.borrow_mut();
            if inner.disposed {
                return Vec::new();
            }
            let mut events = Vec::new();
            if inner.marked_range.take().is_some() {
                inner.edit_generation += 1;
                events.push(inner.make_facts(
                    "compositionEnd",
                    None,
                    Some("insertCompositionText".into()),
                ));
            }
            if inner.dirty {
                inner.dirty = false;
                events.push(inner.make_facts("change", None, None));
            }
            events
        };
        if !events.is_empty() {
            cx.notify(self.entity.entity_id());
        }
        events
    }

    /// Handle pointer press on the editor surface: focus and place caret.
    pub fn handle_mouse_down(
        &self,
        ev: &MouseDownEvent,
        focus_handle: &FocusHandle,
        window: &mut Window,
        cx: &mut App,
    ) -> Vec<ProtoTextEditFacts> {
        let fact = {
            let mut inner = self.inner.borrow_mut();
            if inner.disposed || inner.disabled {
                return Vec::new();
            }
            window.focus(focus_handle, cx);
            if !inner.read_only && inner.hints.input_mode != "none" {
                takes_keyboard(self.entity.entity_id());
                window.request_virtual_keyboard();
            }
            let offset = inner.point_to_byte_offset(ev.position);
            inner.history.typing_at = None;
            let dragged = match ev.click_count {
                _ if ev.modifiers.shift => {
                    let anchor = inner.anchor_offset();
                    anchor..anchor
                }
                0 | 1 => offset..offset,
                2 => word_range(&inner.text, offset),
                _ => {
                    let (start, end) = inner.line_start_end(offset);
                    start..end
                }
            };
            let (anchor, offset) = if ev.modifiers.shift || ev.click_count < 2 {
                (dragged.start, offset)
            } else {
                (dragged.start, dragged.end)
            };
            inner.drag = (ev.click_count < 3 && inner.marked_range.is_none()).then_some(Drag {
                anchor: dragged,
                words: ev.click_count == 2 && !ev.modifiers.shift,
            });
            if inner.set_selection_offsets(anchor, offset) {
                Some(inner.make_facts("selectionChange", None, None))
            } else {
                None
            }
        };
        // The next frame follows the drag, even where the press left the selection as it was.
        cx.notify(self.entity.entity_id());
        let notify = self.inner.borrow().owner_notify.clone();
        if let Some(notify) = notify {
            notify(cx);
        }
        fact.into_iter().collect()
    }

    /// Handle editing, navigation, and clipboard keystrokes.
    /// Printable text input flows through GPUI's `EntityInputHandler::replace_text_in_range`.
    pub fn handle_key_down(
        &self,
        ev: &KeyDownEvent,
        window: &mut Window,
        cx: &mut App,
    ) -> Vec<ProtoTextEditFacts> {
        if window.default_prevented() {
            return Vec::new();
        }
        let mods = &ev.keystroke.modifiers;
        let cmd = mods.platform || mods.control;
        let shift = mods.shift;
        let key = ev.keystroke.key.as_str();
        let reach = Reach::of(mods, cfg!(target_os = "macos"));
        let by_character = reach == Some(Reach::Character);

        let (events, handled) = {
            let mut inner = self.inner.borrow_mut();
            if inner.disposed || inner.disabled {
                return Vec::new();
            }
            match key {
                "a" if cmd && !mods.alt => {
                    let end = inner.text.len();
                    let changed = inner.set_selection_offsets(0, end);
                    let events = if changed {
                        vec![inner.make_facts("selectionChange", None, None)]
                    } else {
                        Vec::new()
                    };
                    (events, true)
                }
                "c" if cmd && !mods.alt => {
                    if inner.selected_range.start < inner.selected_range.end {
                        let copied = inner.text[inner.selected_range.clone()].to_owned();
                        cx.write_to_clipboard(ClipboardItem::new_string(copied));
                    }
                    (Vec::new(), true)
                }
                "x" if cmd && !mods.alt => {
                    if inner.read_only {
                        (Vec::new(), true)
                    } else if inner.selected_range.start < inner.selected_range.end {
                        let copied = inner.text[inner.selected_range.clone()].to_owned();
                        cx.write_to_clipboard(ClipboardItem::new_string(copied));
                        let range = inner.selected_range.clone();
                        let events =
                            inner.apply_user_replacement(range, "", Some("deleteByCut"), false);
                        (events, true)
                    } else {
                        (Vec::new(), true)
                    }
                }
                "v" if cmd && !mods.alt => {
                    if inner.read_only {
                        (Vec::new(), true)
                    } else if let Some(text) = cx.read_from_clipboard().and_then(|item| item.text())
                    {
                        let range = inner
                            .marked_range
                            .clone()
                            .unwrap_or_else(|| inner.selected_range.clone());
                        let events = inner.apply_user_replacement(
                            range,
                            &text,
                            Some("insertFromPaste"),
                            true,
                        );
                        (events, true)
                    } else {
                        (Vec::new(), true)
                    }
                }
                "z" | "y" if cmd && !mods.alt && !(key == "y" && shift) => {
                    if inner.read_only || inner.is_composing() {
                        (Vec::new(), true)
                    } else {
                        (inner.step_history(key == "z" && !shift), true)
                    }
                }
                "backspace" if reach.is_some() => {
                    if inner.read_only {
                        (Vec::new(), true)
                    } else {
                        let range = if let Some(marked) = inner.marked_range.clone() {
                            marked
                        } else if inner.selected_range.start < inner.selected_range.end {
                            inner.selected_range.clone()
                        } else {
                            let prev = inner.reach_back(
                                inner.selected_range.start,
                                reach.unwrap_or(Reach::Character),
                            );
                            prev..inner.selected_range.start
                        };
                        let events = if range.start < range.end {
                            inner.apply_user_replacement(
                                range,
                                "",
                                Some(match reach {
                                    Some(Reach::Word) => "deleteWordBackward",
                                    Some(Reach::Line) => "deleteSoftLineBackward",
                                    _ => "deleteContentBackward",
                                }),
                                false,
                            )
                        } else {
                            Vec::new()
                        };
                        (events, true)
                    }
                }
                "delete" if reach.is_some() => {
                    if inner.read_only {
                        (Vec::new(), true)
                    } else {
                        let range = if let Some(marked) = inner.marked_range.clone() {
                            marked
                        } else if inner.selected_range.start < inner.selected_range.end {
                            inner.selected_range.clone()
                        } else {
                            let next = inner.reach_ahead(
                                inner.selected_range.end,
                                reach.unwrap_or(Reach::Character),
                            );
                            inner.selected_range.end..next
                        };
                        let events = if range.start < range.end {
                            inner.apply_user_replacement(
                                range,
                                "",
                                Some(match reach {
                                    Some(Reach::Word) => "deleteWordForward",
                                    Some(Reach::Line) => "deleteSoftLineForward",
                                    _ => "deleteContentForward",
                                }),
                                false,
                            )
                        } else {
                            Vec::new()
                        };
                        (events, true)
                    }
                }
                "enter" if !cmd => {
                    if inner.multiline && !inner.read_only {
                        let range = inner
                            .marked_range
                            .clone()
                            .unwrap_or_else(|| inner.selected_range.clone());
                        let events = inner.apply_user_replacement(
                            range,
                            "\n",
                            Some("insertLineBreak"),
                            true,
                        );
                        (events, true)
                    } else {
                        (Vec::new(), false)
                    }
                }
                "left" if reach.is_some() => {
                    let collapses = by_character
                        && !shift
                        && inner.selected_range.start < inner.selected_range.end;
                    let next = if collapses {
                        inner.selected_range.start
                    } else {
                        inner.reach_back(inner.caret_offset(), reach.unwrap_or(Reach::Character))
                    };
                    let anchor = if shift { inner.anchor_offset() } else { next };
                    let changed = inner.set_selection_offsets(anchor, next);
                    let events = if changed {
                        vec![inner.make_facts("selectionChange", None, None)]
                    } else {
                        Vec::new()
                    };
                    (events, true)
                }
                "right" if reach.is_some() => {
                    let collapses = by_character
                        && !shift
                        && inner.selected_range.start < inner.selected_range.end;
                    let (next, ends_row) = if collapses {
                        (inner.selected_range.end, false)
                    } else if reach == Some(Reach::Line) {
                        inner.caret_at_row_end()
                    } else {
                        let reach = reach.unwrap_or(Reach::Character);
                        (inner.reach_ahead(inner.caret_offset(), reach), false)
                    };
                    let anchor = if shift { inner.anchor_offset() } else { next };
                    let changed = inner.set_selection_offsets(anchor, next);
                    inner.ends_row = ends_row;
                    let events = if changed {
                        vec![inner.make_facts("selectionChange", None, None)]
                    } else {
                        Vec::new()
                    };
                    (events, true)
                }
                "home" => {
                    let target = if inner.multiline && !cmd {
                        inner.line_start_end(inner.caret_offset()).0
                    } else {
                        0
                    };
                    let anchor = if shift { inner.anchor_offset() } else { target };
                    let changed = inner.set_selection_offsets(anchor, target);
                    let events = if changed {
                        vec![inner.make_facts("selectionChange", None, None)]
                    } else {
                        Vec::new()
                    };
                    (events, true)
                }
                "end" => {
                    let target = if inner.multiline && !cmd {
                        inner.line_start_end(inner.caret_offset()).1
                    } else {
                        inner.text.len()
                    };
                    let anchor = if shift { inner.anchor_offset() } else { target };
                    let changed = inner.set_selection_offsets(anchor, target);
                    let events = if changed {
                        vec![inner.make_facts("selectionChange", None, None)]
                    } else {
                        Vec::new()
                    };
                    (events, true)
                }
                "up" if !cmd && inner.multiline => {
                    let target = inner.move_vertical(inner.caret_offset(), false);
                    let anchor = if shift { inner.anchor_offset() } else { target };
                    let changed = inner.set_selection_offsets(anchor, target);
                    let events = if changed {
                        vec![inner.make_facts("selectionChange", None, None)]
                    } else {
                        Vec::new()
                    };
                    (events, true)
                }
                "down" if !cmd && inner.multiline => {
                    let target = inner.move_vertical(inner.caret_offset(), true);
                    let anchor = if shift { inner.anchor_offset() } else { target };
                    let changed = inner.set_selection_offsets(anchor, target);
                    let events = if changed {
                        vec![inner.make_facts("selectionChange", None, None)]
                    } else {
                        Vec::new()
                    };
                    (events, true)
                }
                _ => (Vec::new(), false),
            }
        };

        if handled {
            cx.stop_propagation();
            if !events.is_empty() {
                cx.notify(self.entity.entity_id());
            }
        }
        events
    }

    /// Schedule controlled owner-value restoration after an edit callback boundary.
    pub fn schedule_controlled_restore(&self, cx: &mut App) {
        schedule_restore_for(&self.inner, cx);
    }

    /// Mark the edit callback boundary active around direct owner dispatch (`handle_key_down`, etc.).
    pub fn begin_edit_callback(&self) -> Option<String> {
        let mut inner = self.inner.borrow_mut();
        if inner.disposed {
            return None;
        }
        let snapshot = inner.owner_text.clone();
        inner.in_edit_callback = true;
        inner.callback_owner_text = Some(snapshot.clone());
        Some(snapshot)
    }

    pub fn end_edit_callback(&self, snapshot: Option<String>) {
        let mut inner = self.inner.borrow_mut();
        if inner.callback_owner_text == snapshot {
            inner.callback_owner_text = None;
        }
        inner.in_edit_callback = false;
    }

    /// Current text value (useful for AccessKit and native inspection).
    pub fn text(&self) -> String {
        self.inner.borrow().text.clone()
    }

    /// Current `Entity<ProtoTextState>` for native GPUI `InputHandler` testing and inspection.
    pub fn entity(&self) -> &Entity<ProtoTextState> {
        &self.entity
    }

    /// Produce the inner GPUI element that lays out, paints text/placeholder/caret/selection,
    /// and binds `Window::handle_input`.
    pub fn element(&self, focus_handle: &FocusHandle) -> impl IntoElement {
        ProtoTextElement {
            entity: self.entity.clone(),
            inner: self.inner.clone(),
            focus_handle: focus_handle.clone(),
        }
    }

    /// Retire this text control lease and drop callbacks so stale events cannot write to it.
    pub fn dispose(&self) {
        let mut inner = self.inner.borrow_mut();
        if inner.disposed {
            return;
        }
        inner.disposed = true;
        inner.lease_epoch += 1;
        inner.edit_generation += 1;
        inner.marked_range = None;
        inner.pending_text = None;
        inner.on_edit = None;
        inner.owner_notify = None;
        let shown_in = inner.blur_sub.take().map(|(window, _)| window);
        let app = inner.app.take();
        drop(inner);
        // A closed dialog takes its editor away before the blur is heard. The entity can live on.
        if !leaves_keyboard(self.entity.entity_id()) {
            return;
        }
        let (Some(window), Some(app)) = (shown_in, app) else {
            return;
        };
        app.spawn(async move |cx| {
            let _ = window.update(cx, |_, window, _| {
                if KEYBOARD_FOR.get().is_none() {
                    window.dismiss_virtual_keyboard();
                }
            });
        })
        .detach();
    }
}

impl Drop for ProtoTextControl {
    fn drop(&mut self) {
        self.dispose();
    }
}

/// Lets assistive technology move the caret and the selection of the editor in `el`.
pub fn text_control_selection<E: StatefulInteractiveElement>(
    el: E,
    control: &ProtoTextControl,
) -> E {
    let entity = control.entity.clone();
    el.on_a11y_action(ak::Action::SetTextSelection, move |data, _, cx| {
        let Some(ak::ActionData::SetTextSelection(selection)) = data else {
            return;
        };
        let (anchor, focus) = (selection.anchor, selection.focus);
        entity.update(cx, |state, cx| {
            let run = state.inner.borrow().run_id;
            if run == Some(anchor.node) && run == Some(focus.node) {
                state.select_characters(anchor.character_index, focus.character_index, cx);
            }
        });
    })
}

/// Wraps the styled root element to publish `text-control` AccessKit properties (`value`,
/// `placeholder`, `disabled`, `read_only`, `required`) onto the single root accessibility node.
pub fn text_control_a11y<E: Element>(
    el: E,
    control: &ProtoTextControl,
    window: &Window,
    cx: &App,
) -> impl Element + use<E> {
    let inner = control.inner.clone();
    let resolve = |ids: &str| {
        let host = cx.try_global::<TextInputHost>()?;
        let text = ids
            .split_ascii_whitespace()
            .filter_map(|id| (host.resolve_text)(window, cx, id))
            .collect::<Vec<_>>()
            .join(" ");
        (!text.is_empty()).then_some(text)
    };
    let label = resolve(&inner.borrow().labelled_by);
    let description = resolve(&inner.borrow().described_by);
    TextControlA11y {
        el,
        inner,
        label,
        description,
    }
}

struct TextControlA11y<E> {
    label: Option<String>,
    description: Option<String>,
    el: E,
    inner: Rc<RefCell<Inner>>,
}

impl<E: Element> Element for TextControlA11y<E> {
    type RequestLayoutState = E::RequestLayoutState;
    type PrepaintState = E::PrepaintState;

    fn id(&self) -> Option<ElementId> {
        self.el.id()
    }

    fn source_location(&self) -> Option<&'static Location<'static>> {
        self.el.source_location()
    }

    fn a11y_role(&self) -> Option<ak::Role> {
        self.el.a11y_role()
    }

    fn write_a11y_info(&self, node: &mut ak::Node) {
        self.el.write_a11y_info(node);
        let inner = self.inner.borrow();
        inner.write_accessibility(node);
        if let Some(label) = &self.label {
            node.set_label(label.clone());
        }
        if let Some(description) = &self.description {
            node.set_description(description.clone());
        }
    }

    fn a11y_synthetic_children(
        &mut self,
        prepaint: &mut Self::PrepaintState,
        builder: &mut A11ySubtreeBuilder,
    ) {
        self.el.a11y_synthetic_children(prepaint, builder);
        let inner = self.inner.borrow();
        let run_id = builder.synthetic_node_id("text-run");
        let mut run = ak::Node::new(ak::Role::TextRun);
        run.set_value(inner.text.clone());
        run.set_character_lengths(
            inner
                .text
                .chars()
                .map(|ch| ch.len_utf8() as u8)
                .collect::<Vec<_>>(),
        );
        if builder.push_child(run_id, run) {
            let position = |offset: usize| ak::TextPosition {
                node: run_id,
                character_index: inner.text[..offset].chars().count(),
            };
            builder.parent_node().set_text_selection(ak::TextSelection {
                anchor: position(inner.anchor_offset()),
                focus: position(inner.caret_offset()),
            });
            drop(inner);
            self.inner.borrow_mut().run_id = Some(run_id);
        }
    }

    fn request_layout(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        self.el.request_layout(id, inspector, window, cx)
    }

    fn prepaint(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        layout: &mut Self::RequestLayoutState,
        window: &mut Window,
        cx: &mut App,
    ) -> Self::PrepaintState {
        self.el.prepaint(id, inspector, bounds, layout, window, cx)
    }

    fn paint(
        &mut self,
        id: Option<&GlobalElementId>,
        inspector: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        layout: &mut Self::RequestLayoutState,
        prepaint: &mut Self::PrepaintState,
        window: &mut Window,
        cx: &mut App,
    ) {
        self.el
            .paint(id, inspector, bounds, layout, prepaint, window, cx);
    }
}

struct ProtoTextElement {
    entity: Entity<ProtoTextState>,
    inner: Rc<RefCell<Inner>>,
    focus_handle: FocusHandle,
}

struct TextPrepaintState {
    scroll: Point<Pixels>,
    lines: Vec<(Range<usize>, ShapedLine)>,
    line_height: Pixels,
    is_placeholder: bool,
    selected_range: Range<usize>,
    marked_range: Option<Range<usize>>,
    caret_offset: usize,
    caret_row: Option<usize>,
    focused: bool,
    disabled: bool,
    text_color: Hsla,
}

impl Element for ProtoTextElement {
    type RequestLayoutState = ();
    type PrepaintState = TextPrepaintState;

    fn id(&self) -> Option<ElementId> {
        None
    }

    fn source_location(&self) -> Option<&'static Location<'static>> {
        None
    }

    fn request_layout(
        &mut self,
        _id: Option<&GlobalElementId>,
        _inspector: Option<&InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        let inner = self.inner.borrow();
        let line_height = window.line_height();
        let line_count = if inner.multiline {
            inner.rows.unwrap_or(2).max(1)
        } else {
            1
        };
        let mut style = Style::default();
        style.size.width = if let Some(cols) = inner.hints.cols {
            (window.text_style().font_size.to_pixels(window.rem_size()) * (cols as f32 * 0.5))
                .into()
        } else {
            relative(1.0).into()
        };
        style.min_size.height = (line_height * (line_count as f32)).into();
        (window.request_layout(style, [], cx), ())
    }

    fn prepaint(
        &mut self,
        _id: Option<&GlobalElementId>,
        _inspector: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        _layout: &mut Self::RequestLayoutState,
        window: &mut Window,
        _cx: &mut App,
    ) -> Self::PrepaintState {
        let style = window.text_style();
        let font_size = style.font_size.to_pixels(window.rem_size());
        let line_height = window.line_height();
        let focused = self.focus_handle.is_focused(window);

        let (
            display_text,
            is_placeholder,
            multiline,
            selected_range,
            marked_range,
            caret_offset,
            disabled,
        ) = {
            let inner = self.inner.borrow();
            let is_placeholder = inner.text.is_empty() && !inner.placeholder.is_empty();
            let display = if is_placeholder {
                inner.placeholder.clone()
            } else {
                inner.text.clone()
            };
            (
                display,
                is_placeholder,
                inner.multiline,
                inner.selected_range.clone(),
                inner.marked_range.clone(),
                inner.caret_offset(),
                inner.disabled,
            )
        };

        let text_color = if is_placeholder {
            Hsla {
                a: style.color.a * 0.55,
                ..style.color
            }
        } else {
            style.color
        };

        let mut lines = Vec::new();
        let mut offset = 0usize;
        let segments: Vec<&str> = if multiline {
            display_text.split('\n').collect()
        } else {
            vec![display_text.as_str()]
        };
        for (idx, seg) in segments.iter().enumerate() {
            let line_start = offset;
            let line_end = line_start + seg.len();
            let runs = if seg.is_empty() {
                Vec::new()
            } else if !is_placeholder {
                let mut line_runs = Vec::new();
                if let Some(marked) = &marked_range {
                    let m_start = marked.start.clamp(line_start, line_end) - line_start;
                    let m_end = marked.end.clamp(line_start, line_end) - line_start;
                    if m_start > 0 {
                        line_runs.push(TextRun {
                            len: m_start,
                            font: style.font(),
                            color: text_color,
                            background_color: None,
                            underline: None,
                            strikethrough: None,
                        });
                    }
                    if m_end > m_start {
                        line_runs.push(TextRun {
                            len: m_end - m_start,
                            font: style.font(),
                            color: text_color,
                            background_color: None,
                            underline: Some(UnderlineStyle {
                                thickness: px(1.0),
                                color: Some(text_color),
                                wavy: false,
                            }),
                            strikethrough: None,
                        });
                    }
                    if m_end < seg.len() {
                        line_runs.push(TextRun {
                            len: seg.len() - m_end,
                            font: style.font(),
                            color: text_color,
                            background_color: None,
                            underline: None,
                            strikethrough: None,
                        });
                    }
                } else {
                    line_runs.push(TextRun {
                        len: seg.len(),
                        font: style.font(),
                        color: text_color,
                        background_color: None,
                        underline: None,
                        strikethrough: None,
                    });
                }
                line_runs
            } else {
                vec![TextRun {
                    len: seg.len(),
                    font: style.font(),
                    color: text_color,
                    background_color: None,
                    underline: None,
                    strikethrough: None,
                }]
            };
            let shaped = window.text_system().shape_line(
                SharedString::from((*seg).to_owned()),
                font_size,
                &runs,
                None,
            );
            if multiline && bounds.size.width > px(0.) && shaped.width() > bounds.size.width {
                let mut wrapper = window.text_system().line_wrapper(style.font(), font_size);
                let mut cursor = shaped.cursor();
                let mut start = line_start;
                for boundary in wrapper.wrap_line(
                    &[LineFragment::text(seg)],
                    bounds.size.width,
                    IndentAdjustment::default(),
                ) {
                    let end = line_start + boundary.ix;
                    if end > start && end < line_end {
                        lines.push((start..end, cursor.take_until(boundary.ix)));
                        start = end;
                    }
                }
                lines.push((start..line_end, cursor.take_until(seg.len())));
            } else {
                lines.push((line_start..line_end, shaped));
            }
            offset = line_end + if idx + 1 < segments.len() { 1 } else { 0 };
        }

        let ends_row = self.inner.borrow().ends_row;
        let caret_row = row_at(lines.iter().map(|(range, _)| range), caret_offset, ends_row);
        {
            let mut inner = self.inner.borrow_mut();
            inner.last_line_height = line_height;
            if let Some(row) = caret_row {
                let (range, line) = &lines[row];
                let x = line.x_for_index(caret_offset.min(range.end) - range.start);
                let y = line_height * row as f32;
                let width = (bounds.size.width - px(2.)).max(px(0.));
                let height = (bounds.size.height - line_height).max(px(0.));
                inner.scroll.x = if multiline {
                    px(0.)
                } else {
                    inner
                        .scroll
                        .x
                        .clamp((x - width).max(px(0.)), x)
                        .min((line.width() - width).max(px(0.)))
                };
                inner.scroll.y = inner
                    .scroll
                    .y
                    .clamp((y - height).max(px(0.)), y)
                    .min((line_height * lines.len() as f32 - bounds.size.height).max(px(0.)));
            }
            inner.last_bounds = Some(Bounds::new(bounds.origin - inner.scroll, bounds.size));
            inner.last_lines = if is_placeholder {
                Vec::new()
            } else {
                lines
                    .iter()
                    .map(|(range, shaped)| LaidOutLine {
                        byte_range: range.clone(),
                        shaped: shaped.clone(),
                    })
                    .collect()
            };
        }

        TextPrepaintState {
            scroll: self.inner.borrow().scroll,
            lines,
            line_height,
            is_placeholder,
            selected_range,
            marked_range,
            caret_offset,
            caret_row,
            focused,
            disabled,
            text_color,
        }
    }

    fn paint(
        &mut self,
        _id: Option<&GlobalElementId>,
        _inspector: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        _layout: &mut Self::RequestLayoutState,
        prepaint: &mut Self::PrepaintState,
        window: &mut Window,
        cx: &mut App,
    ) {
        window.handle_input(
            &self.focus_handle,
            ElementInputHandler::new(bounds, self.entity.clone()),
            cx,
        );

        if self.inner.borrow().drag.is_some() {
            let entity = self.entity.clone();
            window.on_mouse_event(move |event: &MouseMoveEvent, phase, _, cx| {
                if phase != DispatchPhase::Capture {
                    return;
                }
                entity.update(cx, |state, cx| {
                    // The button was released outside the window.
                    if event.pressed_button != Some(MouseButton::Left) {
                        state.inner.borrow_mut().drag = None;
                        return;
                    }
                    state.change_selection(|inner| inner.drag_to(event.position), cx);
                });
            });
            let inner = self.inner.clone();
            window.on_mouse_event(move |event: &MouseUpEvent, phase, _, _| {
                if phase == DispatchPhase::Capture && event.button == MouseButton::Left {
                    inner.borrow_mut().drag = None;
                }
            });
        }

        let line_height = prepaint.line_height;
        let colors = cx.try_global::<TextControlColors>().copied();
        let selection_color = colors.map_or(
            Hsla {
                h: 0.58,
                s: 0.75,
                l: 0.55,
                a: 0.28,
            },
            |colors| colors.selection,
        );
        let caret_color = colors.map_or(prepaint.text_color, |colors| colors.caret);

        window.with_content_mask(Some(ContentMask { bounds }), |window| {
            let bounds = Bounds::new(bounds.origin - prepaint.scroll, bounds.size);
            for (idx, (line_range, shaped)) in prepaint.lines.iter().enumerate() {
                let line_y = bounds.origin.y + line_height * (idx as f32);
                if prepaint.focused
                    && !prepaint.is_placeholder
                    && prepaint.selected_range.start < prepaint.selected_range.end
                {
                    let sel_start = prepaint
                        .selected_range
                        .start
                        .clamp(line_range.start, line_range.end);
                    let sel_end = prepaint
                        .selected_range
                        .end
                        .clamp(line_range.start, line_range.end);
                    if sel_end > sel_start {
                        let x0 = shaped.x_for_index(sel_start - line_range.start);
                        let x1 = shaped.x_for_index(sel_end - line_range.start);
                        window.paint_quad(fill(
                            Bounds::from_corners(
                                point(bounds.origin.x + x0, line_y),
                                point(bounds.origin.x + x1, line_y + line_height),
                            ),
                            selection_color,
                        ));
                    }
                }
                let _ = shaped.paint(
                    point(bounds.origin.x, line_y),
                    line_height,
                    TextAlign::Left,
                    None,
                    window,
                    cx,
                );
                if prepaint.focused
                    && !prepaint.disabled
                    && prepaint.marked_range.is_none()
                    && prepaint.selected_range.start == prepaint.selected_range.end
                {
                    if prepaint.caret_row == Some(idx) {
                        let caret_x = if prepaint.is_placeholder {
                            px(0.0)
                        } else {
                            // After a row that fills the width it still shows.
                            let last = prepaint.scroll.x + bounds.size.width - px(1.5);
                            shaped
                                .x_for_index(prepaint.caret_offset - line_range.start)
                                .min(last.max(px(0.0)))
                        };
                        window.paint_quad(fill(
                            Bounds::new(
                                point(bounds.origin.x + caret_x, line_y),
                                size(px(1.5), line_height),
                            ),
                            caret_color,
                        ));
                    }
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::{
        canonicalize_text, leaves_keyboard, normalize_max_length, offset_from_utf16, row_at,
        takes_keyboard, truncate_to_utf16_budget, utf16_len, word_end_after, word_range, word_start_before, Inner,
        LaidOutLine, Modifiers, ProtoTextConfig, Reach, ShapedLine,
    };

    #[test]
    fn the_keyboard_follows_the_editor_that_asked_last() {
        let (lyric, search) = (gpui::EntityId::from(1), gpui::EntityId::from(2));
        assert!(takes_keyboard(lyric));
        assert!(!takes_keyboard(lyric));
        // The focus goes straight to another editor, so the keyboard stays.
        assert!(takes_keyboard(search));
        assert!(!leaves_keyboard(lyric));
        assert!(leaves_keyboard(search));
        assert!(takes_keyboard(search) && leaves_keyboard(search));
    }

    #[test]
    fn a_word_key_passes_marks_and_follows_the_platform() {
        let text = "la, 音符_2  !";
        assert_eq!(word_start_before(text, text.len()), 4);
        assert_eq!(word_start_before(text, 4), 0);
        assert_eq!(word_end_after(text, 2), "la, 音符_2".len());
        assert_eq!(word_end_after(text, "la, 音符_2".len()), text.len());

        // An accent of its own stays with its letter.
        let text = "e\u{301}clair cafe\u{301}";
        assert_eq!(word_start_before(text, "e\u{301}clair".len()), 0);
        assert_eq!(word_end_after(text, "e\u{301}clair".len()), text.len());

        // A line that wraps is two rows.
        let rows = [0..6, 6..9, 10..12];
        for (offset, ends_row, row) in [(5, false, 0), (6, false, 1), (6, true, 0), (9, false, 1)] {
            assert_eq!(row_at(rows.iter(), offset, ends_row), Some(row));
        }

        // Chinese wraps between two characters, and the caret can stand on either side of that.
        let mut state = Inner::new(ProtoTextConfig {
            multiline: true,
            default_value: "中文文本".into(),
            ..Default::default()
        });
        state.last_lines = [0..6, 6..12]
            .map(|byte_range| LaidOutLine {
                byte_range,
                shaped: ShapedLine::default(),
            })
            .into();
        state.set_selection_offsets(0, 0);
        let end = state.caret_at_row_end();
        assert_eq!(end, (6, true));
        state.set_selection_offsets(end.0, end.0);
        assert_eq!(state.row_start_end(6), (6, 12));
        state.ends_row = end.1;
        assert_eq!(state.caret_at_row_end(), end, "again at the same place");
        assert_eq!(state.reach_back(6, Reach::Line), 0);
        state.set_selection_offsets(6, 6);
        assert_eq!(state.caret_at_row_end(), (12, false));

        let (alt, control, command) =
            (Modifiers::alt(), Modifiers::control(), Modifiers::command());
        assert_eq!(Reach::of(&Modifiers::shift(), true), Some(Reach::Character));
        assert_eq!(Reach::of(&alt, true), Some(Reach::Word));
        assert_eq!(Reach::of(&command, true), Some(Reach::Line));
        assert_eq!(Reach::of(&control, false), Some(Reach::Word));
        assert_eq!(Reach::of(&alt, false), None);
        assert_eq!(Reach::of(&command, false), None);
    }

    #[test]
    fn accesskit_reports_editor_flags_and_minimum_length() {
        use super::ak;
        let mut state = Inner::new(ProtoTextConfig {
            required: true,
            read_only: true,
            min_length: Some(3),
            default_value: "😀".into(),
            ..Default::default()
        });
        let node = |state: &Inner| {
            let mut node = ak::Node::new(ak::Role::TextInput);
            state.write_accessibility(&mut node);
            node
        };
        assert!(node(&state).is_read_only());
        assert!(node(&state).is_required());
        state.disabled = true;
        assert!(node(&state).is_disabled());
        state.disabled = false;
        state.read_only = false;
        assert_eq!(node(&state).invalid(), Some(ak::Invalid::True));
        state.text.push('a');
        assert_eq!(node(&state).invalid(), None);
    }

    #[test]
    fn history_groups_typing_and_compositions() {
        let mut state = Inner::new(ProtoTextConfig::default());
        for ch in ["a", "b", "c"] {
            let at = state.selected_range.clone();
            state.apply_user_replacement(at, ch, None, true);
        }
        state.apply_marked_replacement(None, "ni", None);
        state.apply_marked_replacement(None, "nihao", None);
        let marked = state.marked_range.clone().unwrap();
        state.apply_user_replacement(marked, "你好", None, true);
        assert_eq!(state.text, "abc你好");
        // Taken back before anything was entered.
        state.apply_marked_replacement(None, "x", None);
        state.apply_marked_replacement(None, "", None);

        let facts = state.step_history(true);
        assert_eq!(facts[0].input_type.as_deref(), Some("historyUndo"));
        assert_eq!(state.text, "abc");
        state.step_history(true);
        assert_eq!(state.text, "");
        assert!(state.step_history(true).is_empty());
        state.step_history(false);
        // A composition that changes nothing keeps what can be done again.
        state.apply_marked_replacement(None, "x", None);
        state.apply_marked_replacement(None, "", None);
        state.step_history(false);
        assert_eq!(state.text, "abc你好");
        state.step_history(true);
        state.apply_marked_replacement(None, "x", None);
        let marked = state.marked_range.clone().unwrap();
        state.apply_user_replacement(marked, "y", None, true);
        assert!(state.step_history(false).is_empty());
        let end = state.selected_range.end;
        state.apply_user_replacement(end..end, "d", None, true);
        state.set_selection_offsets(0, 0);
        state.set_selection_offsets(end + 1, end + 1);
        state.apply_user_replacement(end + 1..end + 1, "e", None, true);
        state.step_history(true);
        assert!(state.text.ends_with('d'), "moving the caret ends the run");
        state.apply_owner_text_now("owner".into());
        assert!(state.step_history(true).is_empty());
    }

    #[test]
    fn words_end_at_spaces_and_marks() {
        let text = "你好 world, a";
        assert_eq!(&text[word_range(text, 3)], "你好");
        assert_eq!(&text[word_range(text, 8)], "world");
        assert_eq!(&text[word_range(text, 12)], ",");
        assert_eq!(&text[word_range(text, text.len())], "a");
        assert_eq!(word_range("", 0), 0..0);
    }

    #[test]
    fn canonicalizes_line_endings_and_max_length() {
        assert_eq!(canonicalize_text("a\r\nb\rc\n", false), "abc");
        assert_eq!(canonicalize_text("a\r\nb\rc\n", true), "a\nb\nc\n");
        assert_eq!(normalize_max_length(0.0), Some(0));
        assert_eq!(normalize_max_length(5.9), Some(5));
        assert_eq!(normalize_max_length(-1.0), None);
        assert_eq!(normalize_max_length(f64::NAN), None);
        assert_eq!(normalize_max_length(f64::INFINITY), None);
    }

    #[test]
    fn owner_replacement_preserves_utf16_selection_and_direction() {
        let mut state = Inner::new(ProtoTextConfig {
            value: Some("abcd".into()),
            ..Default::default()
        });
        state.set_selection_offsets(3, 1);
        state.apply_owner_text_now("你😀b".into());
        assert_eq!(state.selected_range, 3..7);
        assert_eq!(state.selection_facts().direction, "backward");
        state.apply_owner_text_now("你".into());
        assert_eq!(state.selected_range, 3..3);
        assert_eq!(state.selection_facts().direction, "none");
    }

    #[test]
    fn utf16_offsets_handle_surrogate_pairs_and_budget() {
        let sample = "a😀b";
        assert_eq!(utf16_len(sample), 4);
        assert_eq!(offset_from_utf16(sample, 0), 0);
        assert_eq!(offset_from_utf16(sample, 1), 1);
        assert_eq!(offset_from_utf16(sample, 3), 5);
        assert_eq!(offset_from_utf16(sample, 4), 6);
        assert_eq!(truncate_to_utf16_budget("a😀b", 2), "a");
        assert_eq!(truncate_to_utf16_budget("a😀b", 3), "a😀");
        assert_eq!(truncate_to_utf16_budget("a😀b", 0), "");
    }

    #[test]
    fn inner_enforces_max_length_and_composition_deferral() {
        let mut inner = Inner::new(ProtoTextConfig {
            multiline: false,
            value: Some("a".into()),
            max_length: Some(3),
            ..Default::default()
        });
        assert!(inner.controlled);
        // Start composition: "a" -> "a你"
        let start_events = inner.apply_marked_replacement(None, "你", None);
        assert_eq!(start_events.len(), 2);
        assert_eq!(start_events[0].kind, "compositionStart");
        assert_eq!(start_events[1].kind, "input");
        assert!(inner.is_composing());
        assert_eq!(inner.text, "a你");

        // Commit composition: "a你" -> "a你好" (length 3 fits max_length=3)
        let commit_events = inner.apply_user_replacement(1..4, "你好世界", None, true);
        assert_eq!(commit_events.len(), 2);
        assert_eq!(commit_events[0].kind, "compositionEnd");
        assert_eq!(commit_events[1].kind, "input");
        assert_eq!(inner.text, "a你好");
        assert!(!inner.is_composing());
    }
}
