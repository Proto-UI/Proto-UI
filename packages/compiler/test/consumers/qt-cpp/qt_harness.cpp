#include "generated_probe.h"

#include <QApplication>
#include <QEventLoop>
#include <QFile>
#include <QJsonDocument>
#include <QJsonParseError>
#include <QLabel>
#include <QPushButton>
#include <QTextStream>
#include <QTimer>
#include <QVBoxLayout>
#include <QWidget>
#include <iostream>

namespace {
QStringList* g_warnings = nullptr;

void qtMessageHandler(QtMsgType type, const QMessageLogContext&, const QString& message) {
  if (!g_warnings) return;
  if (type == QtWarningMsg || type == QtCriticalMsg || type == QtFatalMsg)
    g_warnings->append(message);
}
}  // namespace

int main(int argc, char** argv) {
  QStringList warnings;
  g_warnings = &warnings;
  qInstallMessageHandler(qtMessageHandler);
  QApplication application(argc, argv);
  if (argc < 2) {
    std::cerr << "usage: qt_probe trace.json\n";
    return 2;
  }
  QFile input(QString::fromLocal8Bit(argv[1]));
  if (!input.open(QIODevice::ReadOnly)) {
    std::cerr << "cannot open trace\n";
    return 2;
  }
  QJsonParseError parseError;
  const QJsonDocument document = QJsonDocument::fromJson(input.readAll(), &parseError);
  if (parseError.error != QJsonParseError::NoError || !document.isObject()) {
    std::cerr << "invalid trace JSON\n";
    return 2;
  }
  const QJsonObject trace = document.object();
  const QJsonObject initialProps = trace.value(QStringLiteral("props")).toObject();

  auto adapter = createProbeAdapter(initialProps, nullptr);
  QWidget window;
  auto* layout = new QVBoxLayout(&window);
  layout->addWidget(adapter->widget());
  window.show();
  application.processEvents();

  QJsonArray events;
  bool reenter = false;
  auto handleSignal = [&](const QString& signal, const QJsonValue& value) {
    events.append(adapter->eventRecord(signal, value));
    if (!reenter) return;
    reenter = false;
    const QString action = adapter->reenterAction();
    if (action.isEmpty()) return;
    const ActionOutcome outcome = adapter->call(action, QJsonArray());
    events.append(adapter->nestedRecord(outcome.status));
  };
  for (const QString& signal : adapter->signalNames()) {
    adapter->connectSignal(signal,
                           [&, signal](const QJsonValue& value) { handleSignal(signal, value); });
  }

  auto observe = [&](const QJsonValue& result) {
    QJsonObject snapshot = adapter->snapshot();
    snapshot.insert(QStringLiteral("events"), events);
    if (!result.isUndefined()) snapshot.insert(QStringLiteral("result"), result);
    return snapshot;
  };

  QJsonArray seen;
  const QJsonArray steps = trace.value(QStringLiteral("steps")).toArray();
  for (const QJsonValue& stepValue : steps) {
    const QJsonArray step = stepValue.toArray();
    const QString kind = step.at(0).toString();
    if (kind == QStringLiteral("snapshot")) {
      seen.append(observe(QJsonValue(QJsonValue::Undefined)));
    } else if (kind == QStringLiteral("props")) {
      const QJsonObject update = step.at(1).toObject();
      for (auto it = update.begin(); it != update.end(); ++it)
        adapter->setProp(it.key(), it.value());
      seen.append(QJsonValue(QJsonValue::Null));
    } else if (kind == QStringLiteral("reenter")) {
      reenter = true;
      seen.append(QJsonValue(QJsonValue::Null));
    } else if (kind == QStringLiteral("wait")) {
      const int milliseconds = step.at(1).toInt();
      QEventLoop loop;
      QTimer::singleShot(milliseconds, &loop, &QEventLoop::quit);
      loop.exec();
      seen.append(QJsonValue(QJsonValue::Null));
    } else if (kind == QStringLiteral("click")) {
      adapter->click();
      application.processEvents();
      seen.append(observe(QJsonValue(QJsonValue::Undefined)));
    } else if (kind == QStringLiteral("call")) {
      const QString name = step.at(1).toString();
      QJsonArray args;
      for (int index = 2; index < step.size(); ++index) args.append(step.at(index));
      const ActionOutcome outcome = adapter->call(name, args);
      QJsonArray result;
      result.append(outcome.status);
      if (outcome.status == QStringLiteral("failed")) result.append(outcome.reason);
      seen.append(observe(QJsonValue(result)));
      application.processEvents();
    } else {
      std::cerr << "unknown trace step\n";
      return 2;
    }
  }

  QJsonArray warningArray;
  for (const QString& warning : warnings) warningArray.append(warning);
  QJsonObject output;
  output.insert(QStringLiteral("seen"), seen);
  output.insert(QStringLiteral("warnings"), warningArray);
  const QByteArray bytes = QJsonDocument(output).toJson(QJsonDocument::Indented);
  std::cout.write(bytes.constData(), bytes.size());
  std::cout.flush();
  return 0;
}
