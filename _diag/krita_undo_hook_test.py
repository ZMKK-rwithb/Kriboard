from krita import Krita
from PyQt5.QtCore import QCoreApplication, QTimer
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

st = {"undo": None, "ug": False, "redo": None, "rg": False}


def in_parent(pr, nd):
    try:
        for n in pr.childNodes():
            if n.uniqueId() == nd.uniqueId():
                return True
    except Exception:
        return True
    return False


def undo_follow(tries=0):
    if st["ug"]:
        return
    snap = st["undo"]
    if not snap:
        return
    nd, pr = snap["node"], snap["parent"]
    still = in_parent(pr, nd)
    out("    [undo_follow] tries=%d 还挂着=%s" % (tries, still))
    if still:
        if tries < 3:
            QTimer.singleShot(0, lambda: undo_follow(tries + 1))
        else:
            st["undo"] = None
        return
    st["undo"] = None
    old = snap.get("old")
    if old is not None:
        st["redo"] = {"node": nd, "parent": old, "at": time.time()}
    st["ug"] = True
    try:
        app.action("edit_undo").trigger()
    finally:
        st["ug"] = False
    out("    [undo_follow] 补了第二刀")


def on_undo():
    if st["ug"] or not st["undo"]:
        return
    out("    [hook-undo] 排到下一拍")
    QTimer.singleShot(0, undo_follow)


def redo_follow(tries=0):
    if st["rg"]:
        return
    snap = st["redo"]
    if not snap:
        return
    nd, old = snap["node"], snap["parent"]
    still = in_parent(old, nd)
    out("    [redo_follow] tries=%d 还在原父节点=%s" % (tries, still))
    if still:
        if tries < 3:
            QTimer.singleShot(0, lambda: redo_follow(tries + 1))
        else:
            st["redo"] = None
        return
    st["redo"] = None
    st["rg"] = True
    try:
        app.action("edit_redo").trigger()
    finally:
        st["rg"] = False
    out("    [redo_follow] 补了第二刀")


def on_redo():
    if st["rg"] or not st["redo"]:
        return
    out("    [hook-redo] 排到下一拍")
    QTimer.singleShot(0, redo_follow)


app.action("edit_undo").triggered.connect(on_undo)
app.action("edit_redo").triggered.connect(on_redo)
out("[0] hook 已挂 undo+redo")

node = find(root, "L4")
above = find(root, "L0")
oldp = node.parentNode()
node.parentNode().removeChildNode(node)
root.addChildNode(node, above)
d.refreshProjection()
moved = names(d)
out("[1] moved :", moved)
st["undo"] = {"node": node, "parent": root, "old": oldp, "at": time.time()}

out("[2] 按一次撤销 ...")
app.action("edit_undo").trigger()
for _ in range(12):
    QCoreApplication.processEvents()
d.waitForDone()
out("[2] after :", names(d))
out("[2] 一步回位:", names(d) == base)

out("[3] 按一次重做 ...")
app.action("edit_redo").trigger()
for _ in range(12):
    QCoreApplication.processEvents()
d.waitForDone()
out("[3] after :", names(d))
out("[3] 一步重做:", names(d) == moved)

d.setModified(False)
d.close()
out("=== 完 ===")
