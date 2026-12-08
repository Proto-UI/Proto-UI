//! Entity-owned async tasks with Latest, Parallel, and Serial policies.
use gpui::*;
use std::{cell::*, collections::BTreeMap, future::*, mem, rc::*, task::Poll};

#[derive(Clone, Copy, Debug, PartialEq, Eq)] pub enum TaskPolicy { Latest, Parallel, Serial }
#[derive(Debug, PartialEq, Eq)] pub enum TaskOutcome<V, E> { Completed(V), Cancelled, Superseded, OwnerEnded, Failed(E) }
use {TaskOutcome::*, TaskPolicy::*};

type Out<V, E> = TaskOutcome<V, E>;
type Term<V, E> = Rc<OnceCell<Out<V, E>>>;
type Res<T, V, E> = Result<TaskStep<T, V, E>, E>;
type Seg<T, V, E> = Box<dyn FnOnce(&mut T, &mut Context<T>) -> Res<T, V, E>>;
type Map<T, V, E> = BTreeMap<u64, (Term<V, E>, Option<Seg<T, V, E>>, Option<Box<dyn FnOnce(bool)>>)>;
type Hook = Option<Option<Box<dyn FnOnce()>>>;
type H<T, V, E> = TaskHandle<T, V, E>;

fn stop<A>(h: Hook, t: Task<A>) { match h { Some(f) => { drop(t); if let Some(f) = f { f(); } } None => t.detach() } }

pub struct TaskOperation<A>(Task<A>, Hook);
impl<A> TaskOperation<A> {
  pub fn cancellable(t: Task<A>) -> Self { Self(t, Some(None)) }
  pub fn with_cancel(t: Task<A>, f: impl FnOnce() + 'static) -> Self { Self(t, Some(Some(Box::new(f)))) }
  pub fn uncancellable(t: Task<A>) -> Self { Self(t, None) }
}

pub struct TaskStep<T, V, E>(Result<V, Box<dyn FnOnce(&Rc<Group<T, V, E>>, u64, &mut AsyncApp)>>);
impl<T: 'static, V: 'static, E: 'static> TaskStep<T, V, E> {
  pub fn complete(v: V) -> Self { Self(Ok(v)) }
  pub fn awaiting<A: 'static>(
    st: impl FnOnce(&mut AsyncApp) -> TaskOperation<A> + 'static,
    res: impl FnOnce(&mut T, &mut Context<T>, A) -> Res<T, V, E> + 'static,
  ) -> Self {
    Self(Err(Box::new(move |g, id, cx| {
      let TaskOperation(task, h) = st(cx);
      if !g.alive() || !g.3.borrow().2.contains_key(&id) { stop(h, task); return; }
      let sl = Rc::new(RefCell::new((Some(Box::pin(task)), Some(res))));
      let (del, wk) = (sl.clone(), Rc::downgrade(g));
      let obs = cx.foreground_executor().spawn(async move {
        let val = poll_fn(|c| del.borrow_mut().0.as_mut().map_or(Poll::Ready(None), |t| t.as_mut().poll(c).map(Some))).await;
        if let (Some(v), Some(r), Some(g)) = (val, del.borrow_mut().1.take(), wk.upgrade()) {
          if let Some(w) = g.3.borrow_mut().2.get_mut(&id).map(|e| { e.1 = Some(Box::new(move |o, c| r(o, c, v))); e.2.take().unwrap() }) { w(true); g.run(id); }
        }
      });
      g.3.borrow_mut().2.get_mut(&id).unwrap().2 = Some(Box::new(move |ok| {
        if ok { obs.detach(); return; }
        drop({ let mut s = sl.borrow_mut(); (h.is_some().then(|| s.0.take()), s.1.take()) });
        stop(h, obs);
      }));
    })))
  }
}

pub struct TaskHandle<T, V, E>(Weak<Group<T, V, E>>, u64, Term<V, E>);
impl<T, V, E> Clone for H<T, V, E> { fn clone(&self) -> Self { Self(self.0.clone(), self.1, self.2.clone()) } }
impl<T: 'static, V: 'static, E: 'static> H<T, V, E> {
  pub fn outcome(&self) -> Option<&Out<V, E>> { self.2.get() }
  pub fn cancel(&self) -> bool { self.outcome().is_none() && self.0.upgrade().is_some_and(|g| g.alive() && g.finish(self.1, Cancelled).is_ok()) }
}

pub struct OwnedTaskGroup<T: 'static, V: 'static, E: 'static>(Rc<Group<T, V, E>>);
impl<T: 'static, V: 'static, E: 'static> OwnedTaskGroup<T, V, E> {
  pub fn new(cx: &Context<T>, p: TaskPolicy) -> Self {
    let g = Rc::new(Group(cx.weak_entity(), cx.to_async(), p, RefCell::default()));
    let w = Rc::downgrade(&g);
    cx.on_release(move |_, _| if let Some(g) = w.upgrade() { g.clear(2, None); }).detach();
    Self(g)
  }
  pub fn start(&self, f: impl FnOnce(&mut T, &mut Context<T>) -> Res<T, V, E> + 'static) -> H<T, V, E> { self.0.start(Box::new(f)) }
  pub fn latest(&self) -> Option<H<T, V, E>> { self.0.3.borrow().3.clone() }
  pub fn defer(&self, cx: &mut Context<T>, f: impl FnOnce(&mut T, &mut Context<T>) -> Res<T, V, E> + 'static) {
    let w = Rc::downgrade(&self.0);
    cx.defer(move |_| if let Some(g) = w.upgrade() { let h = g.start(Box::new(f)); g.3.borrow_mut().3 = Some(h); });
  }
  pub fn defer_cancel(&self, cx: &mut Context<T>) {
    let w = Rc::downgrade(&self.0);
    cx.defer(move |_| if let Some(g) = w.upgrade() { g.clear(0, None); });
  }
  pub fn retire(&self, a: &mut App) { self.0.clear(2, Some(a)); }
  pub fn cancel_all(&self) -> usize { self.0.clear(0, None) }
  pub fn dispose(&self) { self.0.clear(2, None); }
}
impl<T: 'static, V: 'static, E: 'static> Drop for OwnedTaskGroup<T, V, E> { fn drop(&mut self) { self.dispose(); } }

struct Group<T, V, E>(WeakEntity<T>, AsyncApp, TaskPolicy, RefCell<(bool, u64, Map<T, V, E>, Option<H<T, V, E>>)>);
impl<T: 'static, V: 'static, E: 'static> Group<T, V, E> {
  fn settle(ts: Map<T, V, E>, k: u8, a: Option<&mut App>) -> usize {
    let n = ts.len();
    for e in ts.values() { e.0.set(match k { 0 => Cancelled, 1 => Superseded, _ => OwnerEnded }).ok().unwrap(); }
    let f = move || for e in ts.into_values() { if let Some(w) = e.2 { w(false); } };
    match a { Some(a) if n > 0 => a.defer(move |_| f()), _ => f() }
    n
  }
  fn alive(&self) -> bool { !self.3.borrow().0 && (self.0.upgrade().is_some() || { self.clear(2, None); false }) }
  fn start(self: &Rc<Self>, f: Seg<T, V, E>) -> H<T, V, E> {
    let t = Rc::new(OnceCell::new());
    if !self.alive() { t.set(OwnerEnded).ok().unwrap(); return TaskHandle(Weak::new(), 0, t); }
    let mut s = self.3.borrow_mut();
    let (id, old) = (s.1, (self.2 == Latest).then(|| mem::take(&mut s.2)));
    s.1 += 1;
    let run = self.2 != Serial || s.2.is_empty();
    s.2.insert(id, (t.clone(), Some(f), None));
    drop(s);
    if let Some(old) = old { Self::settle(old, 1, None); }
    if run { self.run(id); }
    TaskHandle(Rc::downgrade(self), id, t)
  }
  fn clear(&self, k: u8, a: Option<&mut App>) -> usize {
    if k == 0 && !self.alive() { return 0; }
    let ts = { let mut s = self.3.borrow_mut(); s.0 |= k == 2; mem::take(&mut s.2) };
    Self::settle(ts, k, a)
  }
  fn run(self: &Rc<Self>, id: u64) {
    let w = Rc::downgrade(self);
    self.1.spawn(async move |cx| {
      let Some(g) = w.upgrade() else { return };
      let Some(nx) = g.3.borrow_mut().2.get_mut(&id).and_then(|e| e.1.take()) else { return };
      let mut dn = None;
      let wt = g.0.update(cx, |o, c| match nx(o, c) {
        Ok(TaskStep(Ok(v))) => { dn = Some(g.finish(id, Completed(v))); None }
        Err(e) => { dn = Some(g.finish(id, Failed(e))); None }
        Ok(TaskStep(Err(s))) => Some(s),
      });
      drop(dn);
      match wt { Err(_) => { g.clear(2, None); } Ok(Some(s)) if g.alive() && g.3.borrow().2.contains_key(&id) => s(&g, id, cx), _ => {} }
    }).detach();
  }
  fn finish(self: &Rc<Self>, id: u64, o: Out<V, E>) -> Result<Term<V, E>, Out<V, E>> {
    let (e, nx) = {
      let mut s = self.3.borrow_mut();
      let f = self.2 == Serial && s.2.keys().next() == Some(&id);
      let Some(e) = s.2.remove(&id) else { return Err(o); };
      (e, f.then(|| s.2.keys().next().copied()).flatten())
    };
    e.0.set(o).ok().unwrap();
    if let Some(w) = e.2 { w(false); }
    if let Some(n) = nx { self.run(n); }
    Ok(e.0)
  }
}
