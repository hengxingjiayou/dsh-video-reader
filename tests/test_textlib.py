"""回归测试：画面文字的清洗与合并（2026-12-06）

    python tests/test_textlib.py

每个用例都对应一个真实踩过的坑，别随手删。
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "py"))
from textlib import clean_text, merge_fragments, same_line, strip_ascii_head  # noqa: E402


class TestStripWatermark(unittest.TestCase):
    def test_strip_leading_ascii(self):
        self.assertEqual(strip_ascii_head("SunaookamiRukari 阶堂希罗 连她"), "阶堂希罗 连她")

    def test_strip_short_ascii_not_touched(self):
        # 少于 4 个字符的英文不当作水印
        self.assertEqual(strip_ascii_head("OK 好的"), "OK 好的")

    def test_keep_chinese(self):
        self.assertEqual(strip_ascii_head("泽渡可可 记岔一袋薯片"), "泽渡可可 记岔一袋薯片")


class TestSameLine(unittest.TestCase):
    def test_progressive_reveal_replaces(self):
        # 坑：水印前缀每帧不同，旧版 startswith 判不出来，半截句留了下来
        prev = "naookamiRukari 阶堂希罗 连她"
        cur = "nokamiRukari 阶堂希罗 连她亲手分给你们的东西，她都记不得了"
        self.assertEqual(same_line(prev, cur), "replace")

    def test_shorter_is_skipped(self):
        prev = "阶堂希罗 连她亲手分给你们的东西"
        cur = "阶堂希罗 连她"
        self.assertEqual(same_line(prev, cur), "skip")

    def test_different_line_not_merged(self):
        prev = "泽渡可可 记岔一袋薯片的口味有什么大不了的"
        cur = "佐伯米莉亚 软？那、那个…大叔平时又不怎么挑零食"
        self.assertIsNone(same_line(prev, cur))


class TestMergeFragments(unittest.TestCase):
    def test_merge_comma_continuation(self):
        rows = [(10, "她把话说到一半，"), (12, "又停住了。")]
        self.assertEqual(merge_fragments(rows), [(10, "她把话说到一半，又停住了。")])

    def test_do_not_merge_new_speaker(self):
        rows = [(10, "我把话说到一半，"), (12, "佐伯米莉亚 等一下")]
        self.assertEqual(len(merge_fragments(rows)), 2)

    def test_do_not_merge_far_apart(self):
        rows = [(10, "我把话说到一半，"), (30, "又停住了。")]
        self.assertEqual(len(merge_fragments(rows)), 2)


class TestCleanText(unittest.TestCase):
    def test_strip_auto_and_letter(self):
        self.assertEqual(clean_text("D -一这里是地狱。 Auto"), "-一这里是地狱。")

    def test_keep_normal(self):
        self.assertEqual(clean_text("那是一段回忆"), "那是一段回忆")


if __name__ == "__main__":
    unittest.main(verbosity=2)
