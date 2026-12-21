//! Native GPUI consumer for the C45 same-source List/Detail/Edit + Context + Owned Async Tabs
//! application, including shared-rule edit propagation (`rules.ts` v1 -> v2) and
//! leave-during-pending-request cancellation.

use super::support::ObservedText;
use generated_gpui_consumer::{
    record_editor, record_editor_v2,
    record_store::{Delivery, OutcomePlan, RecordStore},
    records_workspace,
};
use gpui::{
    div, prelude::*, px, rgb, AnyView, Display, Entity, FlexDirection, StyleRefinement,
    TestAppContext, TestDispatcher, Window,
};
use proto_ui_gpui_support::{owned_tasks::TaskOutcome, ActionOutcome};
use std::{cell::RefCell, rc::Rc, sync::Arc};

fn theme(token: &str, style: &mut StyleRefinement) {
    match token {
        "c45-workspace" | "c45-tab-panel" | "c45-record-editor" => {
            style.display = Some(Display::Flex);
            style.flex_direction = Some(FlexDirection::Column);
            style.size.width = Some(px(720.).into());
            style.text.color = Some(rgb(0x223344).into());
            style.text.font_size = Some(px(14.).into());
        }
        _ => panic!("unexpected C45 style token {token:?}"),
    }
}

struct Surface(Option<AnyView>);

impl Render for Surface {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().flex().flex_col().items_start().children(self.0.clone())
    }
}

fn with_app(run: impl FnOnce(&mut TestAppContext, &RecordStore, &ObservedText)) {
    let text = Arc::new(ObservedText::default());
    let mut cx = TestAppContext::build_with_text_system(TestDispatcher::new(0), None, text.clone());
    let store = RecordStore::default();
    cx.update(|app| app.set_global(store.clone()));
    run(&mut cx, &store, &text);
    cx.quit();
}

fn editor_scope(cx: &mut TestAppContext, selected_id: &str) -> record_editor::ContextScope {
    let channel = cx.new(|_| {
        record_editor::WORKSPACE_CTX.provider(record_editor::WorkspaceCtxValue {
            activeTab: "overview".to_owned(),
            rowCount: 2.,
            screen: "detail".to_owned(),
            selectedId: selected_id.to_owned(),
        })
    });
    record_editor::ContextScope::new(theme).with(record_editor::WORKSPACE_CTX, channel)
}

fn editor_v2_scope(cx: &mut TestAppContext, selected_id: &str) -> record_editor_v2::ContextScope {
    let channel = cx.new(|_| {
        record_editor_v2::WORKSPACE_CTX.provider(record_editor_v2::WorkspaceCtxValue {
            activeTab: "overview".to_owned(),
            rowCount: 2.,
            screen: "detail".to_owned(),
            selectedId: selected_id.to_owned(),
        })
    });
    record_editor_v2::ContextScope::new(theme).with(record_editor_v2::WORKSPACE_CTX, channel)
}

#[test]
fn workspace_list_detail_tabs_and_leave_during_pending_request() {
    with_app(|cx, store, text| {
        let tabs = Rc::new(RefCell::new(Vec::<Entity<records_workspace::AsyncTabPanel>>::new()));
        let editors = Rc::new(RefCell::new(Vec::<Entity<records_workspace::RecordEditor>>::new()));
        let tab_sink = tabs.clone();
        let editor_sink = editors.clone();
        let _observe_tabs = cx.update(|app| {
            app.observe_new::<records_workspace::AsyncTabPanel>(move |_, _, cx| {
                tab_sink.borrow_mut().push(cx.entity());
            })
        });
        let _observe_editors = cx.update(|app| {
            app.observe_new::<records_workspace::RecordEditor>(move |_, _, cx| {
                editor_sink.borrow_mut().push(cx.entity());
            })
        });

        store.plan_tab(Delivery::Cancellable, OutcomePlan::Ok);
        let scope = records_workspace::ContextScope::new(theme);
        let workspace = cx
            .update(|app| {
                records_workspace::RecordsWorkspace::mount(
                    records_workspace::RecordsWorkspaceProps::default(),
                    &scope,
                    app,
                )
            })
            .unwrap();
        let _window = cx.add_window(|_, _| Surface(Some(workspace.clone().into())));
        cx.run_until_parked();

        workspace.read_with(cx, |view, _| {
            let p = view.projection();
            assert_eq!(p.rowIds(), "rec-1,rec-2");
            assert_eq!(p.rowCount(), 2.);
            assert_eq!(p.selectedId(), "rec-1");
            assert_eq!(p.screen(), "list");
            assert_eq!(p.activeTab(), "overview");
        });
        assert_eq!(store.requests_for("load-tab").len(), 1);
        assert_eq!(store.requests_for("load-record").len(), 0);

        // Switch Context activeTab while initial tab load is pending -> stale detection on resume.
        assert_eq!(
            workspace.update(cx, |v, cx| v.actions(cx).selectTab("activity".to_owned())),
            ActionOutcome::Committed
        );
        store.requests_for("load-tab")[0].release();
        cx.run_until_parked();
        let tab_panel = tabs.borrow()[0].clone();
        tab_panel.read_with(cx, |panel, _| {
            assert_eq!(panel.projection().panel().kind(), "stale");
            assert_eq!(panel.projection().label(), "Tab:Stale:overview>activity");
        });

        // Reload tab with latest policy and verify Context-driven activity content.
        store.plan_tab(Delivery::Ready, OutcomePlan::Ok);
        assert_eq!(tab_panel.update(cx, |v, cx| v.actions(cx).reload()), ActionOutcome::Committed);
        cx.run_until_parked();
        tab_panel.read_with(cx, |panel, _| {
            assert_eq!(panel.projection().panel().kind(), "ready");
            assert_eq!(panel.projection().label(), "Tab:activity:Activity feed");
        });

        // Add row rec-3 and remove row rec-2, preserving stable identity for remaining rows.
        assert_eq!(
            workspace.update(cx, |v, cx| v
                .actions(cx)
                .addRow("rec-3".to_owned(), "[spec] Gamma".to_owned())),
            ActionOutcome::Committed
        );
        workspace.read_with(cx, |view, _| {
            let p = view.projection();
            assert_eq!(p.rowIds(), "rec-1,rec-2,rec-3");
            assert_eq!(p.rowCount(), 3.);
            assert_eq!(p.selectedId(), "rec-3");
        });
        assert_eq!(
            workspace.update(cx, |v, cx| v.actions(cx).removeRow("rec-2".to_owned())),
            ActionOutcome::Committed
        );
        workspace.read_with(cx, |view, _| {
            let p = view.projection();
            assert_eq!(p.rowIds(), "rec-1,rec-3");
            assert_eq!(p.rowCount(), 2.);
        });

        // Open detail for rec-1 -> keyed RecordEditor mounts and starts cancellable loadRecord.
        store.plan_load(Delivery::Cancellable, OutcomePlan::Ok);
        assert_eq!(
            workspace.update(cx, |v, cx| v.actions(cx).openDetail("rec-1".to_owned())),
            ActionOutcome::Committed
        );
        cx.run_until_parked();
        assert_eq!(store.requests_for("load-record").len(), 1);
        let detail_editor_1 = editors.borrow().last().unwrap().clone();
        let load_task_1 = detail_editor_1
            .read_with(cx, |view, _| view.tasks().load().expect("detail load submitted"));
        let load_req_1 = store.requests_for("load-record")[0].clone();
        assert_eq!(load_req_1.key(), "rec-1");
        assert_eq!(load_task_1.outcome(), None);

        // Leave detail while loadRecord is pending -> retiring keyed child cancels request.
        assert_eq!(
            workspace.update(cx, |v, cx| v.actions(cx).backToList()),
            ActionOutcome::Committed
        );
        cx.run_until_parked();
        assert_eq!(load_task_1.outcome(), Some(&TaskOutcome::OwnerEnded));
        assert!(load_req_1.was_withdrawn());
        load_req_1.release();
        cx.run_until_parked();
        assert!(!load_req_1.was_delivered());

        // Open rec-1 with an UNCANCELLABLE load, then immediately leave to rec-3 ->
        // late rec-1 response cannot corrupt rec-3 detail state.
        store.plan_load(Delivery::Uncancellable, OutcomePlan::Ok);
        assert_eq!(
            workspace.update(cx, |v, cx| v.actions(cx).openDetail("rec-1".to_owned())),
            ActionOutcome::Committed
        );
        cx.run_until_parked();
        let retired_editor = editors.borrow().last().unwrap().clone();
        let retired_task =
            retired_editor.read_with(cx, |view, _| view.tasks().load().expect("rec-1 load"));
        let late_rec1 = store.requests_for("load-record")[1].clone();

        store.plan_load(Delivery::Ready, OutcomePlan::Ok);
        assert_eq!(
            workspace.update(cx, |v, cx| v.actions(cx).openDetail("rec-3".to_owned())),
            ActionOutcome::Committed
        );
        cx.run_until_parked();
        assert_eq!(retired_task.outcome(), Some(&TaskOutcome::OwnerEnded));
        let rec3_editor = editors.borrow().last().unwrap().clone();
        rec3_editor.read_with(cx, |view, _| {
            assert_eq!(view.projection().mode(), "detail");
            assert_eq!(view.projection().statusLabel(), "Editor:detail:rec-3:[spec] Gamma[P3/active]");
        });

        // Release late rec-1 load after rec-3 is live; rec-3 stays intact.
        late_rec1.release();
        cx.run_until_parked();
        assert!(late_rec1.was_delivered());
        rec3_editor.read_with(cx, |view, _| {
            assert_eq!(view.projection().mode(), "detail");
            assert_eq!(view.projection().statusLabel(), "Editor:detail:rec-3:[spec] Gamma[P3/active]");
        });
        text.expect_layout("Editor:detail:rec-3:[spec] Gamma[P3/active]");
    });
}

#[test]
fn record_editor_validation_failure_recovery_retry_and_retire_cancel() {
    with_app(|cx, store, text| {
        store.plan_load(Delivery::Ready, OutcomePlan::Ok);
        let scope = editor_scope(cx, "rec-1");
        let editor = cx
            .update(|app| {
                record_editor::RecordEditor::mount(
                    record_editor::RecordEditorProps { recordId: "rec-1".to_owned() },
                    &scope,
                    app,
                )
            })
            .unwrap();
        let window = cx.add_window(|_, _| Surface(Some(editor.clone().into())));
        cx.run_until_parked();

        editor.read_with(cx, |view, _| {
            let p = view.projection();
            assert_eq!(p.mode(), "detail");
            assert_eq!(p.draftTitle(), "[spec] Alpha");
            assert_eq!(p.draftPriority(), 2.);
            assert_eq!(p.draftStatus(), "active");
            assert_eq!(p.statusLabel(), "Editor:detail:rec-1:[spec] Alpha[P2/active]");
        });

        // Invalid draft blocked by shared rule from rules.ts (v1) without invoking saveRecord.
        assert_eq!(editor.update(cx, |v, cx| v.actions(cx).beginEdit()), ActionOutcome::Committed);
        assert_eq!(
            editor.update(cx, |v, cx| {
                v.actions(cx).updateDraft("Plain title".to_owned(), 2., "active".to_owned())
            }),
            ActionOutcome::Committed
        );
        assert_eq!(editor.update(cx, |v, cx| v.actions(cx).submitSave()), ActionOutcome::Committed);
        cx.run_until_parked();
        assert_eq!(store.save_call_count(), 0);
        editor.read_with(cx, |view, _| {
            let p = view.projection();
            assert_eq!(p.mode(), "editing");
            assert_eq!(p.draftTitle(), "Plain title");
            assert_eq!(p.feedback().kind(), "validation_error");
            let err = p.feedback().as_validation_error().unwrap();
            assert_eq!(err.code, "missing-tag");
            assert_eq!(err.message, "Title must contain [spec]");
        });

        // Valid draft hits a host business conflict error -> keeps draft intact for retry.
        assert_eq!(
            editor.update(cx, |v, cx| {
                v.actions(cx).updateDraft("[spec] Release plan".to_owned(), 2., "active".to_owned())
            }),
            ActionOutcome::Committed
        );
        store.plan_save(
            Delivery::Ready,
            OutcomePlan::Err {
                code: "conflict".to_owned(),
                message: "Version mismatch; retry save".to_owned(),
            },
        );
        assert_eq!(editor.update(cx, |v, cx| v.actions(cx).submitSave()), ActionOutcome::Committed);
        cx.run_until_parked();
        assert_eq!(store.save_call_count(), 1);
        editor.read_with(cx, |view, _| {
            let p = view.projection();
            assert_eq!(p.mode(), "editing");
            assert_eq!(p.draftTitle(), "[spec] Release plan");
            assert_eq!(p.draftPriority(), 2.);
            assert_eq!(p.draftStatus(), "active");
            assert_eq!(p.feedback().kind(), "save_error");
            let err = p.feedback().as_save_error().unwrap();
            assert_eq!(err.code, "conflict");
            assert_eq!(err.message, "Version mismatch; retry save");
        });

        // Retry save with the intact draft -> commits and updates store + painted text.
        store.plan_save(Delivery::Ready, OutcomePlan::Ok);
        assert_eq!(editor.update(cx, |v, cx| v.actions(cx).submitSave()), ActionOutcome::Committed);
        cx.run_until_parked();
        assert_eq!(store.save_call_count(), 2);
        editor.read_with(cx, |view, _| {
            let p = view.projection();
            assert_eq!(p.mode(), "detail");
            assert_eq!(p.feedback().kind(), "saved");
            assert_eq!(
                p.feedback().as_saved().unwrap().summary,
                "rec-1:[spec] Release plan[P2/active]"
            );
            assert_eq!(p.statusLabel(), "Editor:Saved:rec-1:[spec] Release plan[P2/active]");
        });
        assert_eq!(store.stored_record("rec-1").unwrap().title, "[spec] Release plan");
        text.expect_layout("Editor:Saved:rec-1:[spec] Release plan[P2/active]");

        // Explicit cancel during pending save withdraws request.
        store.plan_save(Delivery::Cancellable, OutcomePlan::Ok);
        assert_eq!(editor.update(cx, |v, cx| v.actions(cx).submitSave()), ActionOutcome::Committed);
        cx.run_until_parked();
        let save_task = editor.read_with(cx, |view, _| view.tasks().save().expect("save submitted"));
        let save_req = store.requests_for("save-record")[2].clone();
        assert_eq!(save_task.outcome(), None);
        assert_eq!(
            editor.update(cx, |v, cx| v.actions(cx).cancelPending()),
            ActionOutcome::Committed
        );
        cx.run_until_parked();
        assert_eq!(save_task.outcome(), Some(&TaskOutcome::Cancelled));
        assert!(save_req.was_withdrawn());
        editor.read_with(cx, |view, _| assert_eq!(view.projection().mode(), "cancelled"));

        // Owner retirement during pending save cancels request with OwnerEnded.
        store.plan_save(Delivery::Cancellable, OutcomePlan::Ok);
        assert_eq!(editor.update(cx, |v, cx| v.actions(cx).submitSave()), ActionOutcome::Committed);
        cx.run_until_parked();
        let retiring_task =
            editor.read_with(cx, |view, _| view.tasks().save().expect("retiring save submitted"));
        let retiring_req = store.requests_for("save-record")[3].clone();
        window
            .update(cx, |surface, _, cx| {
                surface.0 = None;
                cx.notify();
            })
            .unwrap();
        cx.run_until_parked();
        drop(editor);
        cx.update(|_| {});
        assert_eq!(retiring_task.outcome(), Some(&TaskOutcome::OwnerEnded));
        assert!(retiring_req.was_withdrawn());
        retiring_req.release();
        cx.run_until_parked();
        assert!(!retiring_req.was_delivered());
    });
}

#[test]
fn shared_rule_edit_propagates_to_gpui_compiled_editor() {
    with_app(|cx, store, _| {
        // 1. Rules v1: "[spec] Release plan" at priority 2 is VALID and calls saveRecord.
        store.plan_load(Delivery::Ready, OutcomePlan::Ok);
        let scope_v1 = editor_scope(cx, "rec-1");
        let editor_v1 = cx
            .update(|app| {
                record_editor::RecordEditor::mount(
                    record_editor::RecordEditorProps { recordId: "rec-1".to_owned() },
                    &scope_v1,
                    app,
                )
            })
            .unwrap();
        cx.run_until_parked();
        assert_eq!(
            editor_v1.update(cx, |v, cx| {
                v.actions(cx).updateDraft("[spec] Release plan".to_owned(), 2., "active".to_owned())
            }),
            ActionOutcome::Committed
        );
        store.plan_save(Delivery::Ready, OutcomePlan::Ok);
        assert_eq!(
            editor_v1.update(cx, |v, cx| v.actions(cx).submitSave()),
            ActionOutcome::Committed
        );
        cx.run_until_parked();
        assert_eq!(store.save_call_count(), 1);
        editor_v1.read_with(cx, |view, _| {
            assert_eq!(view.projection().feedback().kind(), "saved");
            assert_eq!(
                view.projection().feedback().as_saved().unwrap().summary,
                "rec-1:[spec] Release plan[P2/active]"
            );
        });

        // 2. Rules v2 (exact same app.proto.ts compiled after mutating ONLY rules.ts):
        //    REQUIRED_TITLE_TAG = "[ship]", MIN_PRIORITY = 3.
        //    The EXACT same draft now FAILS validation with 0 additional saveRecord calls!
        store.plan_load(Delivery::Ready, OutcomePlan::Ok);
        let scope_v2 = editor_v2_scope(cx, "rec-1");
        let editor_v2 = cx
            .update(|app| {
                record_editor_v2::RecordEditor::mount(
                    record_editor_v2::RecordEditorProps { recordId: "rec-1".to_owned() },
                    &scope_v2,
                    app,
                )
            })
            .unwrap();
        cx.run_until_parked();
        assert_eq!(
            editor_v2.update(cx, |v, cx| {
                v.actions(cx).updateDraft("[spec] Release plan".to_owned(), 2., "active".to_owned())
            }),
            ActionOutcome::Committed
        );
        assert_eq!(
            editor_v2.update(cx, |v, cx| v.actions(cx).submitSave()),
            ActionOutcome::Committed
        );
        cx.run_until_parked();
        assert_eq!(store.save_call_count(), 1, "v2 rule must block save before calling host");
        editor_v2.read_with(cx, |view, _| {
            let p = view.projection();
            assert_eq!(p.canSave(), false);
            assert_eq!(p.feedback().kind(), "validation_error");
            let err = p.feedback().as_validation_error().unwrap();
            assert_eq!(err.code, "missing-tag");
            assert_eq!(err.message, "Title must contain [ship]");
        });

        // Priority 2 with [ship] tag is also rejected by v2 MIN_PRIORITY = 3.
        assert_eq!(
            editor_v2.update(cx, |v, cx| {
                v.actions(cx).updateDraft("[ship] Release plan".to_owned(), 2., "active".to_owned())
            }),
            ActionOutcome::Committed
        );
        assert_eq!(
            editor_v2.update(cx, |v, cx| v.actions(cx).submitSave()),
            ActionOutcome::Committed
        );
        cx.run_until_parked();
        assert_eq!(store.save_call_count(), 1);
        editor_v2.read_with(cx, |view, _| {
            let err = view.projection().feedback().as_validation_error().unwrap();
            assert_eq!(err.code, "priority-range");
            assert_eq!(err.message, "Priority out of range");
        });

        // Draft satisfying v2 rules ("[ship] Release plan", priority 4) saves cleanly.
        assert_eq!(
            editor_v2.update(cx, |v, cx| {
                v.actions(cx).updateDraft("[ship] Release plan".to_owned(), 4., "active".to_owned())
            }),
            ActionOutcome::Committed
        );
        store.plan_save(Delivery::Ready, OutcomePlan::Ok);
        assert_eq!(
            editor_v2.update(cx, |v, cx| v.actions(cx).submitSave()),
            ActionOutcome::Committed
        );
        cx.run_until_parked();
        assert_eq!(store.save_call_count(), 2);
        editor_v2.read_with(cx, |view, _| {
            assert_eq!(view.projection().feedback().kind(), "saved");
            assert_eq!(
                view.projection().feedback().as_saved().unwrap().summary,
                "rec-1:[ship] Release plan[P4/active]"
            );
        });
    });
}
