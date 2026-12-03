from krita import Krita
from PyQt5.QtCore import QTimer
import time

app = Krita.instance()


def out(*a):
    print(" ".join(str(x) for x in a))


def names(d):
    return [n.name() for n in d.rootNode().childNodes()]


def find(root, name):
    for n in root.childNodes():
        if n.name() == name:
            return n
    return None


win = app.activeWindow()
d = app.createDocument(64, 64, "kbhook", "RGBA", "U8", "", 72.0)
win.addView(d)
app.setActiveDocument(d)
out("[0] active:", app.activeDocument().name())

root = d.rootNode()
for i in range(5):
    root.addChildNode(d.createNode("L%d" % i, "paintlayer"), None)
d.refreshProjection()
base = names(d)
out("[0] base:", base)

state = {"snap": None, "guard": False}


def follow(tries=0):
    if state["guard"]:
        return
    snap = state["snap"]
    if not snap:
        return
    nd, pr = snap["node"], snap["parent"]
    still = False
    try:
        for n in pr.childNodes():
            if n.uniqueId() == nd.uniqueId():
                still = True
                break
    except Exception:
        still = True
    out("    [follow] tries=%d 还挂着=%s" % (tries, still))
    if still:
        if tries < 3:
            QTimer.singleShot(0, lambda: follow(tries + 1))
        else:
            state["snap"] = None
        return
    state["snap"] = None
    state["guard"] = True
    try:
        app.action("edit_undo").trigger()
    finally:
        state["guard"] = False
    out("    [follow] 补了第二刀")


def on_undo():
    if state["guard"]:
        return
    if not state["snap"]:
        return
    out("    [hook] 触发，排到下一拍")
    QTimer.singleShot(0, follow)


act = app.action("edit_undo")
act.triggered.connect(on_undo)
out("[0] hook 已挂")

node = find(root, "L4")
above = find(root, "L0")
node.parentNode().removeChildNode(node)
root.addChildNode(node, above)
d.refreshProjection()
out("[1] moved :", names(d))
state["snap"] = {"node": node, "parent": root, "at": time.time()}

out("[2] 按一次撤销 ...")
act.trigger()
for _ in range(8):
    app.processEvents()
d.waitForDone()
out("[2] after :", names(d))
out("[2] 一步回位:", names(d) == base)

d.setModified(False)
d.close()
out("=== 完 ===")
