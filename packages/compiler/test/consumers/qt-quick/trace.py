"""Replay the shared ledger trace against the QML component the probe printed.

Usage: python trace.py <directory holding Ledger.qml, actions.mjs and ledger_trace.json>
Writes ledger_seen.json beside them: the observations and the engine's warnings.
"""
import json
import os
import sys

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

from PySide6.QtCore import QPoint, QUrl, Qt
from PySide6.QtGui import QGuiApplication
from PySide6.QtQuick import QQuickView
from PySide6.QtTest import QTest

directory = os.path.abspath(sys.argv[1])
with open(os.path.join(directory, "ledger_trace.json"), encoding="utf-8") as file:
    trace = json.load(file)

app = QGuiApplication(sys.argv)
view = QQuickView()
warnings = []
view.engine().warnings.connect(lambda items: warnings.extend(item.toString() for item in items))
view.setResizeMode(QQuickView.ResizeMode.SizeRootObjectToView)
view.setInitialProperties(trace["props"])
view.setSource(QUrl.fromLocalFile(os.path.join(directory, "Ledger.qml")))
if view.status() != QQuickView.Status.Ready:
    sys.exit("\n".join(error.toString() for error in view.errors()))
view.resize(240, 80)
view.show()
QTest.qWaitForWindowExposed(view)

ledger = view.rootObject()
# Calling through the engine converts arguments and results as QML itself would.
handle = view.engine().newQObject(ledger)
events = []
reenter = False


def call(name, *args):
    outcome = handle.property(name).callWithInstance(handle, list(args))
    if outcome.isError():
        raise RuntimeError(outcome.toString())
    status = outcome.property("status").toString()
    return [status, outcome.property("reason").toString()] if status == "failed" else [status]


def on_changed(value):
    global reenter
    # A listener reads what the segment published.
    events.append(["changed", value, ledger.property("value"), ledger.property("count")])
    if not reenter:
        return
    reenter = False
    nested = call("silent")
    events.append(["nested", nested[0], ledger.property("count")])


ledger.changed.connect(on_changed)


def observe(result=None):
    text = next(item for item in ledger.childItems() if item.metaObject().className().startswith("QQuickText"))
    seen = {} if result is None else {"result": result}
    seen.update(
        value=ledger.property("value"),
        count=ledger.property("count"),
        text=text.property("text"),
        tone=" ".join(ledger.property("tokens")),
        disabled=not ledger.property("enabled"),
        events=[list(event) for event in events],
    )
    return seen


seen = []
for kind, *rest in trace["steps"]:
    if kind == "snapshot":
        seen.append(observe())
    elif kind == "props":
        for name, value in rest[0].items():
            ledger.setProperty(name, value)
        seen.append(None)
    elif kind == "reenter":
        reenter = True
        seen.append(None)
    elif kind == "click":
        QTest.mouseClick(view, Qt.MouseButton.LeftButton, Qt.KeyboardModifier.NoModifier, QPoint(20, 20))
        app.processEvents()
        seen.append(observe())
    elif kind == "call":
        result = call(*rest)
        app.processEvents()
        seen.append(observe(result))
    else:
        sys.exit(f"unknown step {kind}")

with open(os.path.join(directory, "ledger_seen.json"), "w", encoding="utf-8") as file:
    json.dump({"seen": seen, "warnings": warnings}, file)
