//! Drives sessions from the peer's messages.
//!
//! The hub is where the pieces meet. A `projection.install` is validated and
//! installed in the session's `HostSessionModel`, its template becomes
//! surfaces, and the model's acknowledgement goes back. An activation makes
//! the session's leases routable. A `focus.request` moves GPUI focus and
//! reports what happened. And every sample the router produces is checked
//! against the model before it is sent, so the peer only hears about input on
//! leases the model says are live.
//!
//! The hub never writes to a transport. Replies and samples collect in an
//! outbox the caller drains after each turn, which keeps framing and process
//! management a separate, replaceable concern.

use std::collections::{HashMap, HashSet};

use gpui::{App, Context, EventEmitter, FocusHandle, Refineable, StyleRefinement, Window};
use proto_ui_host_protocol::available_space::AvailableSpaceLeaseState;
use proto_ui_host_protocol::messages::{
    AvailableSpaceFrame, AvailableSpaceRect, ControlLabelKind, ControlLabelPlan, ControlLabelView,
    ExposeCall, FocusResult, HostToPeerMessage, InputSampleMessage, InstanceAssociations,
    InstanceAssociationsSet, MetaSet, NativeControlLabelView, OpenStatus, PeerToHostMessage,
    ProjectionAckMessage, ProjectionOrder, PropsSet, SessionDispose, SessionOpen, WireRecord,
};
use proto_ui_host_protocol::model::{
    ActivationStatus, DefaultActionStatus, DeliveryResult, DetachStatus, HostSessionModel,
    InstallOptions,
};
use proto_ui_host_protocol::wire::{
    A11ySnapshotWire, FocusPlan, HostDiagnostic, InputSample, InstanceId, ProjectionAck,
    ProjectionAckStatus, ProjectionTransaction, SampleId, SessionId,
};
use proto_ui_style::length::LengthContext;
use proto_ui_style::Theme;
use serde_json::{json, Value};

use crate::a11y::{project, A11yIssue, A11yProjection, A11yReference};
use crate::control_label::{ControlLabelRef, LabelRoute, NativeTreeIdentity};
use crate::host::{ProtoHostView, SurfaceChild, SurfaceNode, FOCUS_ROOT_REF};
use crate::input::{SessionRoute, SurfaceId};
use crate::style::{needs_available_space, style_for_feedback_in_region, StyleIssue};
use crate::template::{build, parse, BuildContext, BuildIssue};

/// What the host application decides about one instance it opens.
pub struct SessionConfig {
    pub instance_id: InstanceId,
    /// The Prototype the peer should run, such as `base-button`.
    pub prototype_key: String,
    pub props: WireRecord,
    /// Host-owned content for each slot the template declares.
    pub slots: HashMap<String, Vec<SurfaceChild>>,
    /// The layout of the instance's root, which the application decides.
    pub root_style: StyleRefinement,
    /// The design language's theme, or `None` for the Base family.
    pub theme: Option<&'static Theme>,
    /// The session whose instance this one belongs to, such as a Switch for
    /// its thumb. Open that one first: the peer links the instance to it as
    /// it sets up. Where the instance renders is up to the slots: place it
    /// with [`SurfaceChild::Session`].
    pub parent: Option<SessionId>,
}

struct HubSession {
    config: SessionConfig,
    model: HostSessionModel,
    root_id: SurfaceId,
    focus: FocusHandle,
    /// The surfaces of the last projection that installed, if any.
    surface: Option<SurfaceNode>,
    /// The accessibility snapshot the peer last sent for this session.
    a11y: Option<A11ySnapshotWire>,
    /// What of that snapshot the root reports to accessibility.
    projection: Option<A11yProjection>,
    /// The root's feedback style, as the Prototype last set it.
    feedback: StyleRefinement,
    feedback_tokens: Vec<String>,
    available_lease: AvailableSpaceLeaseState,
    available_rect: Option<AvailableSpaceRect>,
    available_frame: Option<AvailableSpaceFrame>,
    fixed_centered: bool,
    /// Whether the focus plan lets the host focus the root on request.
    focus_programmatic: bool,
    native_identity: NativeTreeIdentity,
    control_label_plan: Option<ControlLabelPlan>,
    control_label_view: Option<ControlLabelView>,
    /// The Expose states as the peer last reported them.
    states: WireRecord,
    /// Delivered samples whose host default action already ran, until a
    /// prevention decides them. A prevention for one of them is late
    /// whenever it arrives.
    default_ran: HashSet<SampleId>,
}

/// A signal an instance emitted outward, for the host application.
///
/// The view emits it as it arrives, to whoever subscribes at that moment;
/// with no subscriber it goes nowhere. A signal is an event, not a record:
/// the host neither keeps nor replays it.
#[derive(Debug, Clone, PartialEq)]
pub struct ExposedSignal {
    pub session_id: SessionId,
    pub name: String,
    pub payload: Value,
}

impl EventEmitter<ExposedSignal> for ProtoHostView {}

/// Something the hub noticed that is not a message to send.
#[derive(Debug, Clone, PartialEq)]
pub enum HubNote {
    /// The peer reported a diagnostic.
    PeerDiagnostic {
        session_id: Option<SessionId>,
        diagnostic: HostDiagnostic,
    },
    /// A template built with issues; the projection was refused before installation.
    Build {
        session_id: SessionId,
        issue: BuildIssue,
    },
    /// A routed sample the model refused, with the model's reason.
    SampleRefused {
        session_id: SessionId,
        kind: String,
        reason: String,
    },
    /// A message about a session this hub never opened.
    UnknownSession { session_id: SessionId, kind: String },
    /// An open for a session that is already open. The open one is left as
    /// it is.
    SessionAlreadyOpen { session_id: SessionId },
    /// An activation the model did not accept.
    ActivationRefused {
        session_id: SessionId,
        status: String,
    },
    /// A detached view other than the installed one: an older one, or one
    /// that was never installed.
    DetachRefused {
        session_id: SessionId,
        view_epoch: u64,
        status: String,
    },
    /// A focus plan for a view other than the installed one.
    FocusPlanRefused {
        session_id: SessionId,
        view_epoch: u64,
        installed: Option<u64>,
    },
    /// An accessibility snapshot for a view other than the installed one.
    SnapshotRefused {
        session_id: SessionId,
        view_epoch: u64,
        installed: Option<u64>,
    },
    /// A default-action prevention that arrived after the host had already
    /// run the default action, as a Tab over T0 does.
    LatePrevention {
        session_id: SessionId,
        sample_id: String,
    },
    /// A native label plan does not belong to the installed surface epoch.
    ControlLabelRefused {
        session_id: SessionId,
        view_epoch: u64,
    },
    /// A feedback style for a view other than the installed one.
    StyleRefused {
        session_id: SessionId,
        view_epoch: u64,
        installed: Option<u64>,
    },
    /// A fact in an accessibility snapshot the host does not project. What it
    /// can project, it still does.
    A11y {
        session_id: SessionId,
        issue: A11yIssue,
    },
}

/// Session state the hub keeps inside the host view.
#[derive(Default)]
pub struct HostHub {
    /// In the order they were opened, which is the order they render in.
    sessions: Vec<(SessionId, HubSession)>,
    outbox: Vec<HostToPeerMessage>,
    notes: Vec<HubNote>,
    next_call: u64,
    /// The environment the peer last heard.
    meta: Option<WireRecord>,
    native_tree: NativeTreeIdentity,
    next_label_revision: u64,
    /// The order of views the peer last heard.
    order: Vec<SessionId>,
    next_available_revision: u64,
}

impl HostHub {
    fn physically_placed(&self, session_id: &str) -> bool {
        self.sessions
            .iter()
            .flat_map(|(_, session)| session.config.slots.values().flatten())
            .any(|child| match child {
                SurfaceChild::Session(id) => id == session_id,
                SurfaceChild::Surface(surface) => {
                    surface.placed_sessions().iter().any(|id| id == session_id)
                }
                SurfaceChild::Text(_) => false,
            })
    }

    fn session_mut(&mut self, session_id: &str) -> Option<&mut HubSession> {
        self.sessions
            .iter_mut()
            .find(|(id, _)| id == session_id)
            .map(|(_, session)| session)
    }

    fn session(&self, session_id: &str) -> Option<&HubSession> {
        self.sessions
            .iter()
            .find(|(id, _)| id == session_id)
            .map(|(_, session)| session)
    }

    /// What a session's root reports: its projection, named by the objects it
    /// is labelled by when those are open.
    ///
    /// Each labelling object reads as its own text name, or else as the text
    /// beneath it; the labels of a labelling object are not followed, as an
    /// accessible name computation does not follow them. With no labelling
    /// object open, the object keeps whatever name it has of its own.
    fn reported(&self, session_id: &str) -> Option<A11yProjection> {
        let mut projection = self.session(session_id)?.projection.clone()?;
        if let Some(reference) = &projection.labelled_by {
            let names: Vec<String> = self
                .labelling(reference)
                .into_iter()
                .filter_map(|labelling| {
                    let own = labelling
                        .projection
                        .as_ref()
                        .and_then(|projection| projection.label.as_ref())
                        .map(|label| label.to_string());
                    let name =
                        own.or_else(|| labelling.surface.as_ref().map(SurfaceNode::text_content))?;
                    (!name.is_empty()).then_some(name)
                })
                .collect();
            if !names.is_empty() {
                projection.label = Some(names.join(" ").into());
            }
        }
        Some(projection)
    }

    /// The open sessions a reference names, in the order it names them. An id
    /// that more than one open session gives itself names the one opened
    /// first, which is the one rendered first: the first in document order,
    /// as an id lookup finds it on the Web.
    fn labelling(&self, reference: &A11yReference) -> Vec<&HubSession> {
        let open = || self.sessions.iter().map(|(_, session)| session);
        match reference {
            A11yReference::Id(id) => open()
                .find(|session| {
                    session.a11y.as_ref().and_then(|a11y| a11y.id.as_deref()) == Some(id.as_str())
                })
                .into_iter()
                .collect(),
            A11yReference::Objects(objects) => objects
                .iter()
                .map(|object| {
                    open().find(|session| {
                        session
                            .a11y
                            .as_ref()
                            .is_some_and(|a11y| &a11y.semantic_object_id == object)
                    })
                })
                // A structured relation holds only while every object it names
                // is open; with one of them gone, none of it applies.
                .collect::<Option<Vec<_>>>()
                .unwrap_or_default(),
        }
    }

    /// Every session opened inside `session_id`, directly or not, each one
    /// before the session it was opened inside.
    fn opened_inside(&self, session_id: &str) -> Vec<SessionId> {
        let mut found: Vec<SessionId> = Vec::new();
        let mut pending = vec![session_id.to_string()];
        while let Some(outer) = pending.pop() {
            for (id, session) in &self.sessions {
                if session.config.parent.as_deref() == Some(outer.as_str())
                    && id != session_id
                    && !found.contains(id)
                {
                    found.push(id.clone());
                    pending.push(id.clone());
                }
            }
        }
        // A session is found only after the one it was opened inside.
        found.reverse();
        found
    }
}

/// Replaces each session placed beneath `surface` with that session's
/// surfaces, which may place more. `open` holds the sessions being placed,
/// so a session placed inside itself is dropped rather than followed.
fn place_sessions(
    mut surface: SurfaceNode,
    roots: &HashMap<&str, SurfaceNode>,
    open: &mut Vec<SessionId>,
) -> SurfaceNode {
    surface.children = std::mem::take(&mut surface.children)
        .into_iter()
        .filter_map(|child| match child {
            SurfaceChild::Surface(inner) => {
                Some(SurfaceChild::from(place_sessions(*inner, roots, open)))
            }
            SurfaceChild::Session(session) => {
                if open.contains(&session) {
                    return None;
                }
                let root = roots.get(session.as_str())?.clone();
                open.push(session);
                let placed = place_sessions(root, roots, open);
                open.pop();
                Some(SurfaceChild::from(placed))
            }
            text @ SurfaceChild::Text(_) => Some(text),
        })
        .collect();
    surface
}

/// Applies a view's focus plan: whether the root is a tab stop, and whether
/// the host may focus it on request.
fn apply_focus_plan(session: &mut HubSession, plan: &FocusPlan) {
    let root_target = plan
        .targets
        .iter()
        .find(|target| target.r#ref == FOCUS_ROOT_REF);
    let sequential = root_target.is_some_and(|target| target.sequential);
    session.focus_programmatic = root_target.is_some_and(|target| target.programmatic);
    session.focus = session.focus.clone().tab_stop(sequential);
    if let Some(root) = session.surface.as_mut() {
        root.focus = root.focus.take().map(|focus| focus.tab_stop(sequential));
    }
}

fn diagnostic(code: &str, message: impl Into<String>) -> HostDiagnostic {
    HostDiagnostic {
        code: code.to_string(),
        message: message.into(),
        data: None,
    }
}

/// A build issue as the diagnostic the peer receives with its refusal.
fn issue_diagnostic(issue: &BuildIssue) -> HostDiagnostic {
    let (code, surface, detail) = match issue {
        BuildIssue::SvgNotRendered { surface, tag } => {
            ("svg-not-rendered", surface, json!({ "tag": tag }))
        }
        BuildIssue::Style { surface, issue } => {
            let detail = match issue {
                StyleIssue::UnknownToken(token) => json!({ "unknownToken": token }),
                StyleIssue::UnresolvedVariable { property, variable } => {
                    json!({ "property": property, "unresolvedVariable": variable })
                }
                StyleIssue::SubstitutionTooDeep { property } => {
                    json!({ "property": property, "substitution": "too-deep" })
                }
                StyleIssue::Unmapped {
                    property,
                    value,
                    reason,
                } => {
                    json!({ "property": property, "value": value, "reason": format!("{reason:?}") })
                }
            };
            ("style-not-rendered", surface, detail)
        }
    };
    HostDiagnostic {
        code: code.to_string(),
        message: format!("the host cannot render `{surface}` faithfully"),
        data: Some(json!({ "surface": surface, "detail": detail })),
    }
}

fn failed_ack(transaction: &ProjectionTransaction, diagnostic: HostDiagnostic) -> ProjectionAck {
    ProjectionAck {
        session_id: transaction.session_id.clone(),
        view_epoch: transaction.view_epoch,
        commit_id: transaction.commit_id,
        status: ProjectionAckStatus::Failed,
        ready_surfaces: Vec::new(),
        diagnostics: vec![diagnostic],
    }
}

impl ProtoHostView {
    /// Opens a session: asks the peer to run a Prototype for one instance.
    pub fn open_session(
        &mut self,
        session_id: impl Into<SessionId>,
        config: SessionConfig,
        cx: &mut Context<Self>,
    ) {
        let session_id = session_id.into();
        // A session id names one instance: a second record under it would
        // take messages meant for the first.
        if self.hub.session(&session_id).is_some() {
            self.hub
                .notes
                .push(HubNote::SessionAlreadyOpen { session_id });
            return;
        }
        self.send_meta(cx);
        self.hub
            .outbox
            .push(HostToPeerMessage::SessionOpen(SessionOpen {
                session_id: session_id.clone(),
                instance_id: config.instance_id.clone(),
                prototype_key: config.prototype_key.clone(),
                props: config.props.clone(),
                parent_session_id: config.parent.clone(),
            }));
        let root_id = format!("{session_id}/proto-surface");
        self.hub.sessions.push((
            session_id.clone(),
            HubSession {
                config,
                model: HostSessionModel::new(session_id),
                root_id,
                focus: cx.focus_handle(),
                surface: None,
                a11y: None,
                projection: None,
                feedback: StyleRefinement::default(),
                feedback_tokens: Vec::new(),
                available_lease: AvailableSpaceLeaseState::default(),
                available_rect: None,
                available_frame: None,
                fixed_centered: false,
                focus_programmatic: false,
                native_identity: NativeTreeIdentity::default(),
                control_label_plan: None,
                control_label_view: None,
                states: WireRecord::new(),
                default_ran: HashSet::new(),
            },
        ));
    }

    /// Tells the peer the environment its rules read as meta, when it differs
    /// from what the peer last heard. GPUI's reduce motion setting is the
    /// `reducedMotion` a Transition shortens its waits for
    /// (P-BASE-TRANSITION-REDUCED-MOTION).
    pub(crate) fn send_meta(&mut self, cx: &App) {
        let reduced = if cx.reduce_motion() {
            "reduce"
        } else {
            "no-preference"
        };
        let meta = WireRecord::from_iter([("reducedMotion".to_string(), json!(reduced))]);
        if self.hub.meta.as_ref() == Some(&meta) {
            return;
        }
        self.hub.meta = Some(meta.clone());
        self.hub
            .outbox
            .push(HostToPeerMessage::MetaSet(MetaSet { meta }));
    }

    /// Replaces a session's props. The peer re-renders, which arrives as a
    /// new commit in the current view.
    pub fn set_props(&mut self, session_id: &str, props: WireRecord) {
        self.hub.outbox.push(HostToPeerMessage::PropsSet(PropsSet {
            session_id: session_id.to_string(),
            props,
        }));
    }

    /// Replaces the dedicated typed label association, never a JSON Prop.
    pub fn set_control_label_association(
        &mut self,
        session_id: &str,
        reference: Option<&ControlLabelRef>,
    ) {
        if self.hub.session(session_id).is_none() {
            self.note_unknown(session_id, "instance.associations");
            return;
        }
        self.hub
            .outbox
            .push(HostToPeerMessage::InstanceAssociations(
                InstanceAssociationsSet {
                    session_id: session_id.to_string(),
                    associations: InstanceAssociations {
                        control_label: reference.map(ControlLabelRef::wire_key),
                    },
                },
            ));
    }

    /// Calls a method the instance exposes, returning the call's identifier;
    /// the peer answers with an `expose.result` carrying it.
    pub fn call_exposed(&mut self, session_id: &str, name: &str, args: Vec<Value>) -> String {
        self.hub.next_call += 1;
        let call_id = format!("{session_id}:call:{}", self.hub.next_call);
        self.hub
            .outbox
            .push(HostToPeerMessage::ExposeCall(ExposeCall {
                session_id: session_id.to_string(),
                call_id: call_id.clone(),
                name: name.to_string(),
                args,
            }));
        call_id
    }

    /// Asks the peer to end a session, and before it every session opened
    /// inside it. Their surfaces stay until the peer reports each one
    /// `session.disposed`, which is when the host tears it down.
    pub fn dispose_session(&mut self, session_id: &str) {
        self.hub
            .outbox
            .push(HostToPeerMessage::SessionDispose(SessionDispose {
                session_id: session_id.to_string(),
            }));
    }

    /// Handles one message from the peer.
    pub fn receive(
        &mut self,
        message: PeerToHostMessage,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        match message {
            PeerToHostMessage::AvailableSpaceLease(message) => {
                let Some(session) = self.hub.session_mut(&message.session_id) else {
                    self.note_unknown(&message.session_id, "available-space.lease");
                    return;
                };
                let current = session.model.snapshot().current_epoch;
                if !session.available_lease.accept(message, current) {
                    return;
                }
                self.refresh_available_space(window, cx);
            }
            PeerToHostMessage::ControlLabelPlan(message) => {
                let Some(session) = self.hub.session_mut(&message.session_id) else {
                    self.note_unknown(&message.session_id, "control-label.plan");
                    return;
                };
                if session.model.snapshot().current_epoch != Some(message.view_epoch)
                    || message.plan.as_ref().is_some_and(|plan| {
                        plan.lease_id.is_empty()
                            || (plan.kind == ControlLabelKind::Target && plan.activation)
                    })
                {
                    self.hub.notes.push(HubNote::ControlLabelRefused {
                        session_id: message.session_id,
                        view_epoch: message.view_epoch,
                    });
                    return;
                }
                if session.control_label_plan != message.plan {
                    // Option changes are an action-generation boundary even
                    // when the physical text surface did not move. Old queued
                    // actions and pointer sequences must not cross off/on.
                    session.control_label_view = None;
                }
                session.control_label_plan = message.plan;
                self.publish_control_labels(window);
                cx.notify();
            }
            PeerToHostMessage::ProjectionInstall(install) => {
                let ack = self.install(install.transaction, window, cx);
                self.hub
                    .outbox
                    .push(HostToPeerMessage::ProjectionAck(ProjectionAckMessage {
                        ack,
                    }));
            }
            PeerToHostMessage::ProjectionActivate(activate) => {
                let Some(session) = self.hub.session_mut(&activate.session_id) else {
                    self.note_unknown(&activate.session_id, "projection.activate");
                    return;
                };
                match session
                    .model
                    .activate(activate.view_epoch, activate.commit_id)
                {
                    ActivationStatus::Activated | ActivationStatus::AlreadyActive => {
                        self.refresh_route(&activate.session_id);
                        self.publish_control_labels(window);
                    }
                    status => self.hub.notes.push(HubNote::ActivationRefused {
                        session_id: activate.session_id,
                        status: format!("{status:?}"),
                    }),
                }
            }
            PeerToHostMessage::ProjectionDetach(detach) => {
                let Some(session) = self.hub.session_mut(&detach.session_id) else {
                    self.note_unknown(&detach.session_id, "projection.detach");
                    return;
                };
                let result = session.model.detach_view(detach.view_epoch);
                if result.status != DetachStatus::Detached {
                    self.hub.notes.push(HubNote::DetachRefused {
                        session_id: detach.session_id,
                        view_epoch: detach.view_epoch,
                        status: format!("{:?}", result.status),
                    });
                    return;
                }
                // The instance lives on without a view (C-LIFECYCLE-0008-E):
                // nothing of it is shown, reported or routed until a greater
                // epoch installs another, so no empty shell stays visible (-J).
                session.surface = None;
                session.available_lease.retire(detach.view_epoch);
                session.available_rect = None;
                session.available_frame = None;
                session.a11y = None;
                session.projection = None;
                self.refresh_route(&detach.session_id);
                self.publish_surfaces(window, cx);
            }
            PeerToHostMessage::FocusPlan(update) => {
                let Some(session) = self.hub.session_mut(&update.session_id) else {
                    self.note_unknown(&update.session_id, "focus.plan");
                    return;
                };
                // A plan describes one view, as a snapshot does.
                let installed = session.model.snapshot().current_epoch;
                if installed != Some(update.view_epoch) {
                    self.hub.notes.push(HubNote::FocusPlanRefused {
                        session_id: update.session_id,
                        view_epoch: update.view_epoch,
                        installed,
                    });
                    return;
                }
                apply_focus_plan(session, &update.focus);
                self.publish_surfaces(window, cx);
            }
            PeerToHostMessage::LeaseRelease(release) => {
                let Some(session) = self.hub.session_mut(&release.session_id) else {
                    self.note_unknown(&release.session_id, "lease.release");
                    return;
                };
                session.model.release_leases(&release.lease_ids);
                self.refresh_route(&release.session_id);
            }
            PeerToHostMessage::DefaultActionPrevent(prevent) => {
                let session_id = prevent.request.session_id.clone();
                let Some(session) = self.hub.session_mut(&session_id) else {
                    self.note_unknown(&session_id, "default-action.prevent");
                    return;
                };
                // The only default action this host runs is Tab's, and it
                // runs at once; a prevention for any other input is in time.
                let in_time = !session.default_ran.remove(&prevent.request.sample_id);
                let status = session
                    .model
                    .request_default_action_prevention(&prevent.request, in_time);
                if status == DefaultActionStatus::LatePrevention {
                    self.hub.notes.push(HubNote::LatePrevention {
                        session_id,
                        sample_id: prevent.request.sample_id,
                    });
                }
            }
            PeerToHostMessage::FocusRequest(request) => {
                if self.hub.session(&request.session_id).is_none() {
                    self.note_unknown(&request.session_id, "focus.request");
                    return;
                }
                let status = self.request_focus(
                    &request.session_id,
                    &request.target,
                    request.action,
                    window,
                    cx,
                );
                self.hub
                    .outbox
                    .push(HostToPeerMessage::FocusResult(FocusResult {
                        session_id: request.session_id,
                        request_id: request.request_id,
                        status,
                    }));
            }
            PeerToHostMessage::A11ySnapshot(snapshot) => {
                let Some(session) = self.hub.session_mut(&snapshot.session_id) else {
                    self.note_unknown(&snapshot.session_id, "a11y.snapshot");
                    return;
                };
                // A snapshot describes one view. The host shows the view it
                // installed last, so only a snapshot for that epoch applies; a
                // late one from a retired view must not overwrite, or with
                // `null` clear, the snapshot of the view on screen.
                let installed = session.model.snapshot().current_epoch;
                if installed != Some(snapshot.view_epoch) {
                    self.hub.notes.push(HubNote::SnapshotRefused {
                        session_id: snapshot.session_id,
                        view_epoch: snapshot.view_epoch,
                        installed,
                    });
                    return;
                }
                let (projection, issues) =
                    snapshot.snapshot.as_ref().map(project).unwrap_or_default();
                session.a11y = snapshot.snapshot;
                session.projection = projection;
                self.note_a11y(&snapshot.session_id, issues);
                self.publish_surfaces(window, cx);
            }
            PeerToHostMessage::StyleApply(style) => {
                let physically_placed = self.hub.physically_placed(&style.session_id);
                let Some(session) = self.hub.session_mut(&style.session_id) else {
                    self.note_unknown(&style.session_id, "style.apply");
                    return;
                };
                // Like a snapshot, a style belongs to one view.
                let installed = session.model.snapshot().current_epoch;
                if installed != Some(style.view_epoch) {
                    self.hub.notes.push(HubNote::StyleRefused {
                        session_id: style.session_id,
                        view_epoch: style.view_epoch,
                        installed,
                    });
                    return;
                }
                let resolved = style_for_feedback_in_region(
                    style.tokens.iter().map(String::as_str),
                    session.config.theme,
                    LengthContext::default(),
                    session.available_rect,
                );
                if resolved.issues.is_empty() {
                    if resolved.fixed_centered
                        && (physically_placed || session.config.root_style.position.is_some())
                    {
                        self.hub.notes.push(HubNote::PeerDiagnostic { session_id: Some(style.session_id),
                            diagnostic: diagnostic("available-space-root-layout-conflict", "fixed-center lowering requires an unpositioned application root at the native window boundary") });
                        return;
                    }
                    session.feedback = resolved.refinement;
                    session.fixed_centered = resolved.fixed_centered;
                    session.feedback_tokens = style.tokens;
                    self.publish_surfaces(window, cx);
                    return;
                }
                // There is no acknowledgement to refuse it with, so the view
                // keeps the last style it could show whole, and the host
                // notes why.
                let surface = session.root_id.clone();
                self.hub
                    .notes
                    .extend(resolved.issues.into_iter().map(|issue| HubNote::Build {
                        session_id: style.session_id.clone(),
                        issue: BuildIssue::Style {
                            surface: surface.clone(),
                            issue,
                        },
                    }));
            }
            PeerToHostMessage::ExposeDescriptor(descriptor) => {
                if let Some(session) = self.hub.session_mut(&descriptor.session_id) {
                    session.states = descriptor.states;
                }
            }
            PeerToHostMessage::ExposeState(state) => {
                if let Some(session) = self.hub.session_mut(&state.session_id) {
                    session.states.insert(state.name, state.value);
                }
            }
            PeerToHostMessage::SessionOpened(opened) => {
                if opened.status == OpenStatus::Failed {
                    for diagnostic in opened.diagnostics {
                        self.hub.notes.push(HubNote::PeerDiagnostic {
                            session_id: Some(opened.session_id.clone()),
                            diagnostic,
                        });
                    }
                }
            }
            PeerToHostMessage::SessionDisposed(disposed) => {
                if self.hub.session(&disposed.session_id).is_none() {
                    return;
                }
                // No instance outlives the one it belongs to. The peer reports
                // the sessions opened inside this one ended first; any it has
                // not, the host ends here and asks the peer to end as well.
                let inside = self.hub.opened_inside(&disposed.session_id);
                for session_id in &inside {
                    self.hub
                        .outbox
                        .push(HostToPeerMessage::SessionDispose(SessionDispose {
                            session_id: session_id.clone(),
                        }));
                }
                for session_id in inside.iter().chain([&disposed.session_id]) {
                    self.end_session(session_id);
                }
                self.publish_surfaces(window, cx);
            }
            PeerToHostMessage::Diagnostic(message) => {
                self.hub.notes.push(HubNote::PeerDiagnostic {
                    session_id: message.session_id,
                    diagnostic: message.diagnostic,
                });
            }
            PeerToHostMessage::ExposeSignal(signal) => {
                if self.hub.session(&signal.session_id).is_none() {
                    self.note_unknown(&signal.session_id, "expose.signal");
                    return;
                }
                cx.emit(ExposedSignal {
                    session_id: signal.session_id,
                    name: signal.name,
                    payload: signal.payload,
                });
            }
            // Handshake, lifecycle and call results are the peer's own record;
            // nothing on the host depends on them yet.
            PeerToHostMessage::PeerHello(_)
            | PeerToHostMessage::Lifecycle(_)
            | PeerToHostMessage::ExposeResult(_) => {}
        }
    }

    /// Takes everything to send to the peer: replies in the order they were
    /// made, then the input routed since the last call, as samples the model
    /// has accepted.
    pub fn take_outbox(&mut self) -> Vec<HostToPeerMessage> {
        let label_actions = self.bridge.borrow_mut().label_input.drain();
        for action in label_actions {
            let valid = self.hub.session(&action.session_id).is_some_and(|session| {
                session.control_label_plan.as_ref().is_some_and(|plan| {
                    plan.kind == ControlLabelKind::Label
                        && plan.activation
                        && plan.lease_id == action.lease_id
                }) && session.control_label_view.as_ref().is_some_and(|view| {
                    view.view.is_some()
                        && view.revision == action.view_revision
                        && view.view_epoch == action.view_epoch
                }) && session.model.snapshot().active_epoch == Some(action.view_epoch)
            });
            if valid {
                self.hub
                    .outbox
                    .push(HostToPeerMessage::ControlLabelActivate(action));
            }
        }
        let routed = self.bridge.borrow_mut().drain();
        for routed in routed {
            let Some(session) = self.hub.session_mut(&routed.session_id) else {
                continue;
            };
            match session.model.deliver(&routed.sample) {
                DeliveryResult::Delivered { lease_ids } => {
                    if routed.default_ran {
                        session.default_ran.insert(routed.sample.sample_id.clone());
                    }
                    self.hub
                        .outbox
                        .push(HostToPeerMessage::InputSample(InputSampleMessage {
                            session_id: routed.session_id,
                            // Exactly the leases the model delivered to.
                            sample: InputSample {
                                lease_ids,
                                ..routed.sample
                            },
                        }));
                }
                DeliveryResult::Rejected { reason } => {
                    self.hub.notes.push(HubNote::SampleRefused {
                        session_id: routed.session_id,
                        kind: routed.sample.kind,
                        reason: format!("{reason:?}"),
                    });
                }
            }
        }
        std::mem::take(&mut self.hub.outbox)
    }

    /// Takes what the hub noticed since the last call.
    pub fn take_notes(&mut self) -> Vec<HubNote> {
        std::mem::take(&mut self.hub.notes)
    }

    /// The Expose states the peer last reported for a session.
    pub fn exposed_states(&self, session_id: &str) -> Option<&WireRecord> {
        self.hub.session(session_id).map(|session| &session.states)
    }

    /// The accessibility snapshot the peer last sent for a session.
    pub fn a11y_snapshot(&self, session_id: &str) -> Option<&A11ySnapshotWire> {
        self.hub.session(session_id)?.a11y.as_ref()
    }

    /// The current installed snapshots bind tree visibility to their own roots.
    pub(crate) fn a11y_tree_visibility(&self) -> HashMap<(&str, &str), bool> {
        self.hub
            .sessions
            .iter()
            .filter_map(|(id, session)| {
                let tree = session.a11y.as_ref()?.tree.as_ref()?;
                Some(((id.as_str(), session.root_id.as_str()), tree.hidden))
            })
            .collect()
    }

    /// Whether the focus plan lets the host focus a session's root on request.
    /// Surfaces the application renders without a session have no plan, and
    /// nothing withholds their focus.
    pub(crate) fn focus_programmatic(&self, session_id: &str) -> bool {
        self.hub
            .session(session_id)
            .is_none_or(|session| session.focus_programmatic)
    }

    /// What a session's root reports to accessibility.
    pub fn a11y_projection(&self, session_id: &str) -> Option<&A11yProjection> {
        self.hub.session(session_id)?.projection.as_ref()
    }

    /// What a session's root reports to accessibility, with the name it takes
    /// from other sessions resolved.
    pub fn reported_a11y(&self, session_id: &str) -> Option<A11yProjection> {
        self.hub.reported(session_id)
    }

    /// The sessions whose surfaces the view renders, in document order.
    pub fn rendered_sessions(&self) -> Vec<SessionId> {
        let mut sessions: Vec<SessionId> = Vec::new();
        let mut pending: Vec<&SurfaceNode> = self.surfaces.iter().rev().collect();
        while let Some(surface) = pending.pop() {
            if !sessions.contains(&surface.session) {
                sessions.push(surface.session.clone());
            }
            let children: Vec<&SurfaceNode> = surface.child_surfaces().collect();
            pending.extend(children.into_iter().rev());
        }
        sessions
    }

    /// Forgets a session: its model, its surfaces and its route.
    fn end_session(&mut self, session_id: &str) {
        let Some(index) = self
            .hub
            .sessions
            .iter()
            .position(|(id, _)| id == session_id)
        else {
            return;
        };
        let (_, mut session) = self.hub.sessions.remove(index);
        session.model.dispose();
        self.bridge.borrow_mut().remove_session(session_id);
    }

    /// Validates, installs and renders one projection.
    ///
    /// The template is parsed before the model allocates anything: a
    /// projection that cannot be rendered is refused whole, rather than
    /// installed with leases for surfaces that will never exist.
    fn install(
        &mut self,
        transaction: ProjectionTransaction,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> ProjectionAck {
        let session_id = transaction.session_id.clone();
        if self.hub.session(&session_id).is_none() {
            self.note_unknown(&session_id, "projection.install");
            return failed_ack(
                &transaction,
                diagnostic("unknown-session", "the host never opened this session"),
            );
        }
        let template = match parse(&transaction.template) {
            Ok(template) => template,
            Err(error) => {
                let mut refused = diagnostic("template-invalid", error.to_string());
                refused.data = Some(json!({ "path": error.path }));
                return failed_ack(&transaction, refused);
            }
        };

        let region = crate::available_space::root_region(window, cx.entity_id());
        let physically_placed = self.hub.physically_placed(&session_id);
        let session = self.hub.session_mut(&session_id).expect("checked above");
        let available = session
            .available_lease
            .current(transaction.view_epoch)
            .and(region);
        if needs_available_space(transaction.style.iter().map(String::as_str))
            && available.is_none()
        {
            return failed_ack(&transaction, diagnostic("available-space-required", "root-content style requires the current native view/Module lease and actual window root"));
        }
        let (root, mut issues) = build(
            &template,
            BuildContext {
                session_id: &session_id,
                root_id: &session.root_id,
                root_style: session.config.root_style.clone(),
                focus: Some(session.focus.clone()),
                theme: session.config.theme,
                slots: &session.config.slots,
            },
        );
        // The root's feedback style is part of the view, so a token the host
        // cannot render refuses the projection as a template token does.
        let feedback = style_for_feedback_in_region(
            transaction.style.iter().map(String::as_str),
            session.config.theme,
            LengthContext::default(),
            available,
        );
        if feedback.fixed_centered
            && (physically_placed || session.config.root_style.position.is_some())
        {
            return failed_ack(&transaction, diagnostic("available-space-root-layout-conflict", "fixed-center lowering requires an unpositioned application root at the native window boundary"));
        }
        issues.extend(feedback.issues.into_iter().map(|issue| BuildIssue::Style {
            surface: session.root_id.clone(),
            issue,
        }));
        // A projection the host cannot render faithfully is refused whole,
        // before the model allocates anything and before anything is shown.
        // No governed rule lets a host drop an SVG or a style declaration and
        // still call the projection applied, so every build issue counts.
        if !issues.is_empty() {
            let diagnostics = issues.iter().map(issue_diagnostic).collect();
            self.hub
                .notes
                .extend(issues.into_iter().map(|issue| HubNote::Build {
                    session_id: session_id.clone(),
                    issue,
                }));
            return ProjectionAck {
                session_id: transaction.session_id.clone(),
                view_epoch: transaction.view_epoch,
                commit_id: transaction.commit_id,
                status: ProjectionAckStatus::Unsupported,
                ready_surfaces: Vec::new(),
                diagnostics,
            };
        }

        let ack = session
            .model
            .install_projection(&transaction, &InstallOptions::default());
        if ack.status != ProjectionAckStatus::Applied {
            return ack;
        }
        session.surface = Some(root);
        apply_focus_plan(session, &transaction.focus);
        session.feedback = feedback.refinement;
        session.feedback_tokens = transaction.style.clone();
        session.fixed_centered = feedback.fixed_centered;
        session.available_rect = available;
        // The installed view's own snapshot, which may be `null`: a new view
        // does not inherit the old one's.
        let (projection, issues) = transaction.a11y.as_ref().map(project).unwrap_or_default();
        session.a11y = transaction.a11y;
        session.projection = projection;
        self.note_a11y(&session_id, issues);
        // A trigger owns input inside it on behalf of its group's anchor.
        self.bridge.borrow_mut().set_trigger_anchor(
            &session_id,
            transaction
                .events
                .trigger
                .as_ref()
                .map(|trigger| trigger.anchor.clone()),
        );
        self.publish_surfaces(window, cx);
        ack
    }

    /// Makes the router follow the model's current leases for a session.
    fn refresh_route(&mut self, session_id: &str) {
        let Some(session) = self.hub.session(session_id) else {
            return;
        };
        match SessionRoute::from_snapshot(&session.model.snapshot(), session.root_id.clone()) {
            Some(route) => self.bridge.borrow_mut().upsert_session(route),
            None => self.bridge.borrow_mut().remove_session(session_id),
        }
    }

    /// Renders every session's surfaces, each root carrying the instance's
    /// current accessibility projection.
    ///
    /// A session placed in another's slot renders there, inside the instance
    /// it belongs to; the rest render at the top level, in the order they
    /// were opened.
    fn publish_surfaces(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let roots: HashMap<&str, SurfaceNode> = self
            .hub
            .sessions
            .iter()
            .filter_map(|(id, session)| {
                if needs_available_space(session.feedback_tokens.iter().map(String::as_str))
                    && session.available_rect.is_none()
                {
                    return None;
                }
                let mut root = session.surface.clone()?;
                root.a11y = self.hub.reported(id);
                // The Prototype's feedback style first, then the application's
                // own root style over it: the consumer wins, as it does over
                // the Web's `@layer proto-ui` (C-PROTOTYPE-STYLE-CLOSURE-0001).
                let mut style = session.feedback.clone();
                style.refine(&session.config.root_style);
                root.style = style;
                Some((id.as_str(), root))
            })
            .collect();
        self.bridge.borrow_mut().fixed_centers = self
            .hub
            .sessions
            .iter()
            .filter_map(|(_, session)| {
                if session.fixed_centered {
                    session
                        .available_rect
                        .map(|rect| (session.root_id.clone(), rect))
                } else {
                    None
                }
            })
            .collect();
        // A session placed in another's slot renders only there, also while
        // that instance has no view to place it in.
        let placed: HashSet<SessionId> = self
            .hub
            .sessions
            .iter()
            .flat_map(|(_, session)| session.config.slots.values().flatten())
            .flat_map(|child| match child {
                SurfaceChild::Session(session) => vec![session.clone()],
                SurfaceChild::Surface(surface) => surface.placed_sessions(),
                SurfaceChild::Text(_) => Vec::new(),
            })
            .collect();
        self.surfaces = self
            .hub
            .sessions
            .iter()
            .filter(|(id, _)| !placed.contains(id))
            .filter_map(|(id, _)| {
                let root = roots.get(id.as_str())?.clone();
                Some(place_sessions(root, &roots, &mut vec![id.clone()]))
            })
            .collect();
        self.publish_control_labels(window);
        self.publish_order();
        self.subscribe_focus(window, cx);
        cx.notify();
    }

    /// Recompute center and max-size from a single same-frame host region.
    /// This queues diagnostics to the peer; it never waits for guest IPC in paint.
    pub(crate) fn refresh_available_space(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let region = crate::available_space::root_region(window, cx.entity_id());
        let mut changed = false;
        for (session_id, session) in &mut self.hub.sessions {
            let epoch = session.model.snapshot().current_epoch;
            let lease = epoch
                .and_then(|epoch| session.available_lease.current(epoch))
                .cloned();
            let next = lease.as_ref().and(region);
            if next != session.available_rect {
                session.available_rect = next;
                changed = true;
                let resolved = style_for_feedback_in_region(
                    session.feedback_tokens.iter().map(String::as_str),
                    session.config.theme,
                    LengthContext::default(),
                    next,
                );
                if resolved.issues.is_empty() {
                    session.feedback = resolved.refinement;
                    session.fixed_centered = resolved.fixed_centered;
                }
            }
            let Some(lease) = lease else {
                session.available_frame = None;
                continue;
            };
            let same = session.available_frame.as_ref().is_some_and(|frame| {
                frame.lease_id == lease.lease_id
                    && frame.view_epoch == lease.view_epoch
                    && frame.module_epoch == lease.module_epoch
                    && frame.rect == next
            });
            if !same {
                self.hub.next_available_revision += 1;
                let frame = AvailableSpaceFrame {
                    session_id: session_id.clone(),
                    view_epoch: lease.view_epoch,
                    module_epoch: lease.module_epoch,
                    lease_id: lease.lease_id,
                    revision: self.hub.next_available_revision,
                    rect: next,
                };
                self.hub
                    .outbox
                    .push(HostToPeerMessage::AvailableSpaceFrame(frame.clone()));
                session.available_frame = Some(frame);
            }
        }
        if changed {
            self.publish_surfaces(window, cx);
        }
    }

    /// Publishes only host-owned views in the actual GPUI window/tree. This
    /// queues data; layout and paint never synchronously enter the guest.
    pub(crate) fn publish_control_labels(&mut self, window: &Window) {
        let rendered: HashSet<SessionId> = self.rendered_sessions().into_iter().collect();
        let scope = format!(
            "window:{:?}:tree:{}",
            window.window_handle().window_id(),
            self.hub.native_tree.0
        );
        let mut routes = HashMap::new();
        for (session_id, session) in &mut self.hub.sessions {
            let Some(plan) = &session.control_label_plan else {
                session.control_label_view = None;
                continue;
            };
            let snapshot = session.model.snapshot();
            let Some(epoch) = snapshot.current_epoch.or_else(|| {
                session
                    .control_label_view
                    .as_ref()
                    .map(|view| view.view_epoch)
            }) else {
                continue;
            };
            let present = rendered.contains(session_id) && snapshot.active_epoch == Some(epoch);
            let view = present.then(|| NativeControlLabelView {
                identity: format!("surface:{}:epoch:{}", session.native_identity.0, epoch),
                scope: scope.clone(),
                // The root has no separate consumer-owned naming channel.
                // Proto-authored names are checked by the A11y Module itself.
                authored_name: false,
            });
            let unchanged = session.control_label_view.as_ref().is_some_and(|old| {
                old.view_epoch == epoch && old.lease_id == plan.lease_id && old.view == view
            });
            if !unchanged {
                self.hub.next_label_revision += 1;
                let message = ControlLabelView {
                    session_id: session_id.clone(),
                    view_epoch: epoch,
                    lease_id: plan.lease_id.clone(),
                    revision: self.hub.next_label_revision,
                    view,
                };
                self.hub
                    .outbox
                    .push(HostToPeerMessage::ControlLabelView(message.clone()));
                session.control_label_view = Some(message);
            }
            if present && plan.kind == ControlLabelKind::Label && plan.activation {
                let revision = session
                    .control_label_view
                    .as_ref()
                    .expect("current native view")
                    .revision;
                routes.insert(
                    session.root_id.clone(),
                    LabelRoute {
                        session_id: session_id.clone(),
                        view_epoch: epoch,
                        lease_id: plan.lease_id.clone(),
                        view_revision: revision,
                    },
                );
            }
        }
        self.bridge.borrow_mut().label_input.replace_routes(routes);
    }

    pub(crate) fn publish_order(&mut self) {
        // Focus orders a navigation's members by the order their views show
        // in, so the peer hears it whenever it changes (HC-FOCUS-ORDER-0001).
        let order = self.rendered_sessions();
        if order != self.hub.order {
            self.hub
                .outbox
                .push(HostToPeerMessage::ProjectionOrder(ProjectionOrder {
                    sessions: order.clone(),
                }));
            self.hub.order = order;
        }
    }

    fn note_a11y(&mut self, session_id: &str, issues: Vec<A11yIssue>) {
        self.hub
            .notes
            .extend(issues.into_iter().map(|issue| HubNote::A11y {
                session_id: session_id.to_string(),
                issue,
            }));
    }

    fn note_unknown(&mut self, session_id: &str, kind: &str) {
        self.hub.notes.push(HubNote::UnknownSession {
            session_id: session_id.to_string(),
            kind: kind.to_string(),
        });
    }
}
