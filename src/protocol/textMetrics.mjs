/**
 * 文本字数口径（全仓唯一）。
 *
 * 作者口径（2026-11-30）：「小说软件计数」，中文按字符计，**标点算字，空白不算**
 * （空格、换行、制表、全角空格一律不计）。按码点遍历，emoji 等代理对只算 1 个字。
 */
export function countNovelChars(value) {
  let count = 0
  for (const char of String(value ?? '')) {
    if (!/\s/u.test(char)) count += 1
  }
  return count
}
