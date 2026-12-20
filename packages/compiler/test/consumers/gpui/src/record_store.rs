//! Typed GPUI host loader/saver bindings for the C45 same-source List/Detail/Edit
//! + Context + Owned Async Tabs application (`app.load-tab`, `app.load-record`,
//! `app.save-record`).

use crate::{record_editor, record_editor_v2, records_workspace};
use gpui::{AsyncApp, Global, Task};
use proto_ui_gpui_support::owned_tasks::TaskOperation;
use std::{
    cell::{Cell, RefCell},
    collections::{HashMap, VecDeque},
    future::poll_fn,
    rc::Rc,
    task::{Poll, Waker},
};

#[derive(Clone, Copy)]
pub enum Delivery {
    Ready,
    Cancellable,
    Uncancellable,
}

#[derive(Clone)]
pub enum OutcomePlan {
    Ok,
    Err { code: String, message: String },
}

#[derive(Clone, Debug, PartialEq)]
pub struct StoredRecord {
    pub id: String,
    pub title: String,
    pub priority: f64,
    pub status: String,
}

#[derive(Clone)]
pub struct StoreRequest(Rc<RequestInner>);

struct RequestInner {
    operation: &'static str,
    key: String,
    released: Cell<bool>,
    waker: RefCell<Option<Waker>>,
    withdrawn: Cell<bool>,
    delivered: Cell<bool>,
}

impl StoreRequest {
    pub fn operation(&self) -> &'static str {
        self.0.operation
    }
    pub fn key(&self) -> &str {
        &self.0.key
    }
    pub fn was_withdrawn(&self) -> bool {
        self.0.withdrawn.get()
    }
    pub fn was_delivered(&self) -> bool {
        self.0.delivered.get()
    }

    pub fn release(&self) {
        self.0.released.set(true);
        let waker = self.0.waker.borrow_mut().take();
        if let Some(waker) = waker {
            waker.wake();
        }
    }

    async fn wait(&self) {
        poll_fn(|cx| {
            if self.0.released.get() {
                Poll::Ready(())
            } else {
                *self.0.waker.borrow_mut() = Some(cx.waker().clone());
                Poll::Pending
            }
        })
        .await;
    }
}

struct StoreControl {
    records: HashMap<String, StoredRecord>,
    tabs: HashMap<String, String>,
    tab_plans: VecDeque<(Delivery, OutcomePlan)>,
    load_plans: VecDeque<(Delivery, OutcomePlan)>,
    save_plans: VecDeque<(Delivery, OutcomePlan)>,
    requests: Vec<StoreRequest>,
}

#[derive(Clone)]
pub struct RecordStore(Rc<RefCell<StoreControl>>);

impl Global for RecordStore {}

impl Default for RecordStore {
    fn default() -> Self {
        let mut records = HashMap::new();
        records.insert(
            "rec-1".to_owned(),
            StoredRecord {
                id: "rec-1".to_owned(),
                title: "[spec] Alpha".to_owned(),
                priority: 2.,
                status: "active".to_owned(),
            },
        );
        records.insert(
            "rec-2".to_owned(),
            StoredRecord {
                id: "rec-2".to_owned(),
                title: "[spec] Beta".to_owned(),
                priority: 1.,
                status: "draft".to_owned(),
            },
        );
        records.insert(
            "rec-3".to_owned(),
            StoredRecord {
                id: "rec-3".to_owned(),
                title: "[spec] Gamma".to_owned(),
                priority: 3.,
                status: "active".to_owned(),
            },
        );
        let mut tabs = HashMap::new();
        tabs.insert("overview".to_owned(), "Overview notes".to_owned());
        tabs.insert("activity".to_owned(), "Activity feed".to_owned());
        Self(Rc::new(RefCell::new(StoreControl {
            records,
            tabs,
            tab_plans: VecDeque::new(),
            load_plans: VecDeque::new(),
            save_plans: VecDeque::new(),
            requests: Vec::new(),
        })))
    }
}

impl RecordStore {
    pub fn plan_tab(&self, delivery: Delivery, outcome: OutcomePlan) {
        self.0.borrow_mut().tab_plans.push_back((delivery, outcome));
    }

    pub fn plan_load(&self, delivery: Delivery, outcome: OutcomePlan) {
        self.0.borrow_mut().load_plans.push_back((delivery, outcome));
    }

    pub fn plan_save(&self, delivery: Delivery, outcome: OutcomePlan) {
        self.0.borrow_mut().save_plans.push_back((delivery, outcome));
    }

    pub fn requests_for(&self, operation: &str) -> Vec<StoreRequest> {
        self.0
            .borrow()
            .requests
            .iter()
            .filter(|req| req.operation() == operation)
            .cloned()
            .collect()
    }

    pub fn save_call_count(&self) -> usize {
        self.requests_for("save-record").len()
    }

    pub fn stored_record(&self, id: &str) -> Option<StoredRecord> {
        self.0.borrow().records.get(id).cloned()
    }

    fn begin(&self, operation: &'static str, key: String) -> (Delivery, OutcomePlan, StoreRequest) {
        let mut control = self.0.borrow_mut();
        let queue = match operation {
            "load-tab" => &mut control.tab_plans,
            "load-record" => &mut control.load_plans,
            "save-record" => &mut control.save_plans,
            _ => panic!("unknown store operation {operation}"),
        };
        let (delivery, outcome) = queue
            .pop_front()
            .unwrap_or_else(|| panic!("unexpected {operation} call for {key:?}"));
        let request = StoreRequest(Rc::new(RequestInner {
            operation,
            key,
            released: Cell::new(false),
            waker: RefCell::new(None),
            withdrawn: Cell::new(false),
            delivered: Cell::new(false),
        }));
        control.requests.push(request.clone());
        (delivery, outcome, request)
    }

    fn resolve_tab(&self, selected: &str, plan: &OutcomePlan) -> Result<String, (String, String)> {
        match plan {
            OutcomePlan::Err { code, message } => Err((code.clone(), message.clone())),
            OutcomePlan::Ok => self
                .0
                .borrow()
                .tabs
                .get(selected)
                .cloned()
                .ok_or_else(|| ("not-found".to_owned(), format!("Missing tab {selected}"))),
        }
    }

    fn resolve_load(
        &self,
        record_id: &str,
        plan: &OutcomePlan,
    ) -> Result<StoredRecord, (String, String)> {
        match plan {
            OutcomePlan::Err { code, message } => Err((code.clone(), message.clone())),
            OutcomePlan::Ok => self
                .0
                .borrow()
                .records
                .get(record_id)
                .cloned()
                .ok_or_else(|| ("not-found".to_owned(), format!("Missing record {record_id}"))),
        }
    }

    fn resolve_save(
        &self,
        record: StoredRecord,
        plan: &OutcomePlan,
    ) -> Result<StoredRecord, (String, String)> {
        match plan {
            OutcomePlan::Err { code, message } => Err((code.clone(), message.clone())),
            OutcomePlan::Ok => {
                self.0.borrow_mut().records.insert(record.id.clone(), record.clone());
                Ok(record)
            }
        }
    }
}

fn schedule<T: 'static>(
    delivery: Delivery,
    request: StoreRequest,
    cx: &mut AsyncApp,
    produce: impl FnOnce() -> T + 'static,
) -> TaskOperation<T> {
    let cancellable = match delivery {
        Delivery::Ready => {
            request.0.delivered.set(true);
            return TaskOperation::cancellable(Task::ready(produce()));
        }
        Delivery::Cancellable => true,
        Delivery::Uncancellable => false,
    };
    let pending = request.clone();
    let task = cx.foreground_executor().spawn(async move {
        pending.wait().await;
        pending.0.delivered.set(true);
        produce()
    });
    if cancellable {
        TaskOperation::with_cancel(task, move || {
            request.0.withdrawn.set(true);
            drop(request.0.waker.borrow_mut().take());
        })
    } else {
        TaskOperation::uncancellable(task)
    }
}

pub fn load_workspace_tab(
    selected: String,
    cx: &mut AsyncApp,
) -> TaskOperation<records_workspace::LoadTabResult> {
    let store = cx.read_global::<RecordStore, _>(|store, _| store.clone());
    let (delivery, plan, request) = store.begin("load-tab", selected.clone());
    schedule(delivery, request, cx, move || match store.resolve_tab(&selected, &plan) {
        Ok(text) => records_workspace::LoadTabResult::ok(text),
        Err((code, message)) => {
            records_workspace::LoadTabResult::err(records_workspace::LoadTabResultErrError {
                code,
                message,
            })
        }
    })
}

pub fn load_workspace_record(
    record_id: String,
    cx: &mut AsyncApp,
) -> TaskOperation<records_workspace::LoadRecordResult> {
    let store = cx.read_global::<RecordStore, _>(|store, _| store.clone());
    let (delivery, plan, request) = store.begin("load-record", record_id.clone());
    schedule(delivery, request, cx, move || match store.resolve_load(&record_id, &plan) {
        Ok(rec) => {
            records_workspace::LoadRecordResult::ok(records_workspace::LoadRecordResultOkValue {
                id: rec.id,
                priority: rec.priority,
                status: rec.status,
                title: rec.title,
            })
        }
        Err((code, message)) => {
            records_workspace::LoadRecordResult::err(records_workspace::LoadRecordResultErrError {
                code,
                message,
            })
        }
    })
}

pub fn save_workspace_record(
    record_id: String,
    title: String,
    priority: f64,
    status: String,
    cx: &mut AsyncApp,
) -> TaskOperation<records_workspace::SaveRecordResult> {
    let store = cx.read_global::<RecordStore, _>(|store, _| store.clone());
    let (delivery, plan, request) = store.begin("save-record", record_id.clone());
    let record = StoredRecord { id: record_id, title, priority, status };
    schedule(delivery, request, cx, move || match store.resolve_save(record, &plan) {
        Ok(rec) => {
            records_workspace::SaveRecordResult::ok(records_workspace::SaveRecordResultOkValue {
                id: rec.id,
                priority: rec.priority,
                status: rec.status,
                title: rec.title,
            })
        }
        Err((code, message)) => {
            records_workspace::SaveRecordResult::err(records_workspace::SaveRecordResultErrError {
                code,
                message,
            })
        }
    })
}

pub fn load_editor_record(
    record_id: String,
    cx: &mut AsyncApp,
) -> TaskOperation<record_editor::LoadRecordResult> {
    let store = cx.read_global::<RecordStore, _>(|store, _| store.clone());
    let (delivery, plan, request) = store.begin("load-record", record_id.clone());
    schedule(delivery, request, cx, move || match store.resolve_load(&record_id, &plan) {
        Ok(rec) => record_editor::LoadRecordResult::ok(record_editor::LoadRecordResultOkValue {
            id: rec.id,
            priority: rec.priority,
            status: rec.status,
            title: rec.title,
        }),
        Err((code, message)) => {
            record_editor::LoadRecordResult::err(record_editor::LoadRecordResultErrError {
                code,
                message,
            })
        }
    })
}

pub fn save_editor_record(
    record_id: String,
    title: String,
    priority: f64,
    status: String,
    cx: &mut AsyncApp,
) -> TaskOperation<record_editor::SaveRecordResult> {
    let store = cx.read_global::<RecordStore, _>(|store, _| store.clone());
    let (delivery, plan, request) = store.begin("save-record", record_id.clone());
    let record = StoredRecord { id: record_id, title, priority, status };
    schedule(delivery, request, cx, move || match store.resolve_save(record, &plan) {
        Ok(rec) => record_editor::SaveRecordResult::ok(record_editor::SaveRecordResultOkValue {
            id: rec.id,
            priority: rec.priority,
            status: rec.status,
            title: rec.title,
        }),
        Err((code, message)) => {
            record_editor::SaveRecordResult::err(record_editor::SaveRecordResultErrError {
                code,
                message,
            })
        }
    })
}

pub fn load_editor_v2_record(
    record_id: String,
    cx: &mut AsyncApp,
) -> TaskOperation<record_editor_v2::LoadRecordResult> {
    let store = cx.read_global::<RecordStore, _>(|store, _| store.clone());
    let (delivery, plan, request) = store.begin("load-record", record_id.clone());
    schedule(delivery, request, cx, move || match store.resolve_load(&record_id, &plan) {
        Ok(rec) => {
            record_editor_v2::LoadRecordResult::ok(record_editor_v2::LoadRecordResultOkValue {
                id: rec.id,
                priority: rec.priority,
                status: rec.status,
                title: rec.title,
            })
        }
        Err((code, message)) => {
            record_editor_v2::LoadRecordResult::err(record_editor_v2::LoadRecordResultErrError {
                code,
                message,
            })
        }
    })
}

pub fn save_editor_v2_record(
    record_id: String,
    title: String,
    priority: f64,
    status: String,
    cx: &mut AsyncApp,
) -> TaskOperation<record_editor_v2::SaveRecordResult> {
    let store = cx.read_global::<RecordStore, _>(|store, _| store.clone());
    let (delivery, plan, request) = store.begin("save-record", record_id.clone());
    let record = StoredRecord { id: record_id, title, priority, status };
    schedule(delivery, request, cx, move || match store.resolve_save(record, &plan) {
        Ok(rec) => {
            record_editor_v2::SaveRecordResult::ok(record_editor_v2::SaveRecordResultOkValue {
                id: rec.id,
                priority: rec.priority,
                status: rec.status,
                title: rec.title,
            })
        }
        Err((code, message)) => {
            record_editor_v2::SaveRecordResult::err(record_editor_v2::SaveRecordResultErrError {
                code,
                message,
            })
        }
    })
}
