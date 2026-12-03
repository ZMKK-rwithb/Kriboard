from krita import Krita

app = Krita.instance()
d = app.activeDocument()
if d is None:
    print("没有打开的文档")
else:
    print("文档:", d.name())
    root = d.rootNode()

    def walk(n, depth):
        try:
            kids = n.childNodes()
        except Exception as e:
            print("  " * depth + "%s 读取失败: %s" % (n.name(), e))
            return
        print("  " * depth + "%-18s type=%-12s kids=%d" % (n.name(), n.type(), len(kids)))
        for k in kids:
            walk(k, depth + 1)

    walk(root, 0)
    print("=== 完 ===")
