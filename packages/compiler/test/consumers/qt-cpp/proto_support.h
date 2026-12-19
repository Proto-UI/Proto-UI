#pragma once

#include <QJsonArray>
#include <QJsonObject>
#include <QJsonValue>
#include <QString>
#include <QStringList>
#include <QVariant>
#include <QWidget>
#include <deque>
#include <functional>
#include <map>
#include <memory>
#include <utility>

struct ActionOutcome {
  QString status;
  QString reason;
};

inline ActionOutcome committedOutcome() { return {QStringLiteral("committed"), QString()}; }
inline ActionOutcome queuedOutcome() { return {QStringLiteral("queued"), QString()}; }
inline ActionOutcome failedOutcome(const QString& reason) {
  return {QStringLiteral("failed"), reason};
}

class ActionRuntime {
  bool deferring_ = false;
  std::deque<std::function<ActionOutcome()>> queue_;

 public:
  ActionOutcome dispatch(std::function<ActionOutcome()> fn) {
    if (deferring_) {
      queue_.push_back(std::move(fn));
      return queuedOutcome();
    }
    deferring_ = true;
    ActionOutcome outcome = committedOutcome();
    try {
      outcome = fn();
      while (!queue_.empty()) {
        auto job = std::move(queue_.front());
        queue_.pop_front();
        job();
      }
      deferring_ = false;
      return outcome;
    } catch (...) {
      deferring_ = false;
      throw;
    }
  }
};

struct TaskToken {
  bool canceled = false;
  bool completed = false;
};

class TaskGroup {
  std::map<QString, std::shared_ptr<TaskToken>> latest_;

 public:
  template <typename Fn>
  void startLatest(const QString& key, Fn&& fn) {
    auto previous = latest_.find(key);
    if (previous != latest_.end()) previous->second->canceled = true;
    auto token = std::make_shared<TaskToken>();
    latest_[key] = token;
    fn(token);
  }

  void cancel(const QString& key) {
    auto it = latest_.find(key);
    if (it != latest_.end()) it->second->canceled = true;
  }

  void complete(const std::shared_ptr<TaskToken>& token) {
    if (token) token->completed = true;
  }
};

inline QJsonValue jsonValue(bool value) { return QJsonValue(value); }
inline QJsonValue jsonValue(double value) { return QJsonValue(value); }
inline QJsonValue jsonValue(const QString& value) { return QJsonValue(value); }
inline QJsonValue jsonValue(const QStringList& value) {
  QJsonArray array;
  for (const auto& item : value) array.append(item);
  return QJsonValue(array);
}

struct ProbeAdapter {
  virtual ~ProbeAdapter() = default;
  virtual QWidget* widget() = 0;
  virtual QJsonObject snapshot() = 0;
  virtual ActionOutcome call(const QString& name, const QJsonArray& args) = 0;
  virtual void setProp(const QString& name, const QJsonValue& value) = 0;
  virtual void click() = 0;
  virtual QStringList signalNames() const = 0;
  virtual void connectSignal(const QString& name,
                             std::function<void(const QJsonValue&)> callback) = 0;
  virtual QJsonArray eventRecord(const QString& signal, const QJsonValue& value) const = 0;
  virtual QString reenterAction() const = 0;
  virtual QJsonArray nestedRecord(const QString& status) const = 0;
};

std::unique_ptr<ProbeAdapter> createProbeAdapter(const QJsonObject& initialProps, QWidget* parent);
