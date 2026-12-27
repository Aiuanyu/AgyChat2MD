import importlib.machinery
import importlib.util
import sys
import unittest
from pathlib import Path

loader = importlib.machinery.SourceFileLoader("agy_muse", str(Path(__file__).resolve().parents[1] / "agy-export"))
agy = importlib.util.module_from_spec(importlib.util.spec_from_loader("agy_muse", loader))
sys.modules["agy_muse"] = agy
loader.exec_module(agy)

OLD = """---
message_count: 2
---

## 👤 User 1

first question about something long enough

## 🤖 Muse 1
<sup>20261227 10:00 +08:00</sup>

[linked](https://example.com) answer that is long enough
"""


def msg(role, content, minute):
    return {"role": role, "content": content, "createdAt": f"2026-12-27T02:{minute:02d}:00.000Z"}


class MuseMerge(unittest.TestCase):
    def test_overlap_appends_only_new(self):
        cache = {"more": True, "messages": [msg("assistant", "linked answer that is long enough", 0),
                                            msg("user", "next", 5)]}
        text, mode, added = agy.muse_merge(OLD, cache, "now")
        self.assertEqual((mode, added), ("A", 1))
        self.assertIn("## 👤 User 2\n", text)
        self.assertIn("message_count: 3", text)

    def test_no_overlap_is_marked(self):
        text, mode, _ = agy.muse_merge(OLD, {"more": True, "messages": [msg("user", "unrelated", 30)]}, "now")
        self.assertEqual(mode, "gap")
        self.assertIn("匯出有缺口", text)

    def test_short_thread_without_file_is_complete(self):
        _, mode, added = agy.muse_merge("", {"more": False, "messages": [msg("user", "hi", 1)]}, "now")
        self.assertEqual((mode, added), ("A", 1))


if __name__ == "__main__":
    unittest.main()
