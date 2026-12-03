from krita import Krita

app = Krita.instance()


def out(*a):
    print(" ".join(str(x) for x in a))


def make_doc():
    d = app.createDocument(64, 64, "kbdiag", "RGBA", "U8", "", 72.0)
    root = d.rootNode()
    for i in range(5):
        n = d.createNode("L%d" % i, "paintlayer")
        root.addChildNode(n, None)
    d.refreshProjection()
    return d


def names(d):
    return [n.name() for n in d.rootNode().childNodes()]


def close_doc(d):
    try:
        d.setModified(False)
        d.close()
    except Exception:
        pass


def active_name():
    d = app.activeDocument()
    return d.name() if d else None


out("=== Kriboard 图层重排诊断 v2 ===")

# [1] setChildNodes 的传参方向：reversed 传进去
d = make_doc()
app.setActiveDocument(d)
out("[1] active:", active_name())
root = d.rootNode()
kids = root.childNodes()
base = [n.name() for n in kids]
want = [kids[0], kids[1], kids[5], kids[2], kids[3], kids[4]]
out("[1] before:", base)
out("[1] want  :", [n.name() for n in want])
root.setChildNodes(list(reversed(want)))
out("[1] after :", names(d))
close_doc(d)

# [2] 同一目标，正序传进去
d = make_doc()
app.setActiveDocument(d)
root = d.rootNode()
kids = root.childNodes()
want = [kids[0], kids[1], kids[5], kids[2], kids[3], kids[4]]
root.setChildNodes(want)
out("[2] after :", names(d))
close_doc(d)

# [3] setChildNodes 是否一步可撤销
d = make_doc()
app.setActiveDocument(d)
out("[3] active:", active_name())
root = d.rootNode()
kids = root.childNodes()
base = [n.name() for n in kids]
want = [kids[0], kids[1], kids[5], kids[2], kids[3], kids[4]]
root.setChildNodes(list(reversed(want)))
mid = names(d)
app.action("edit_undo").trigger()
d.waitForDone()
back = names(d)
out("[3] base :", base)
out("[3] moved:", mid)
out("[3] undo1:", back)
out("[3] 一步回到初始:", back == base)
close_doc(d)

# [4] 不摘除，直接 addChildNode(node, above)
d = make_doc()
app.setActiveDocument(d)
root = d.rootNode()
kids = root.childNodes()
base = [n.name() for n in kids]
root.addChildNode(kids[5], kids[1])
mid = names(d)
app.action("edit_undo").trigger()
d.waitForDone()
back = names(d)
out("[4] base :", base)
out("[4] moved:", mid)
out("[4] undo1:", back)
out("[4] 一步回到初始:", back == base)
close_doc(d)

out("=== 完 ===")
