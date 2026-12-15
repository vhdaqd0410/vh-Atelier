// AI 人名条模块：纯函数自检（不联网）
const path = require('path');
const assert = require('assert');
global.window = {};
delete global.CSInterface;
require(path.join(__dirname, '..', 'js', 'ai-name.js'));

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  [OK] ' + name); }
  else { fail++; console.log('  [FAIL] ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
}

const M = window.__vhAiName;
ok('模块已导出', !!(M && M.extract));
ok('configured() 不抛错', typeof M.configured() === 'boolean');

ok('剧名取路径里的《》',
  M._showNameOf('F:\\001AI漫剧\\054-H0219-12012《谁将彩墨换此身》\\剧本\\1.docx') === '谁将彩墨换此身',
  M._showNameOf('F:\\001AI漫剧\\054-H0219-12012《谁将彩墨换此身》\\剧本\\1.docx'));

ok('剧名去【1-63】与《》',
  M._showNameOf('F:\\a\\【1-63】《一触即发》剧本.docx') === '一触即发',
  M._showNameOf('F:\\a\\【1-63】《一触即发》剧本.docx'));

ok('剧名去「_剧本原文」',
  M._showNameOf('F:\\a\\石英岭金泪_剧本原文.docx') === '石英岭金泪',
  M._showNameOf('F:\\a\\石英岭金泪_剧本原文.docx'));

ok('剧名去英文后缀',
  M._showNameOf('F:\\a\\《黑手党》英_修复.docx') === '黑手党',
  M._showNameOf('F:\\a\\《黑手党》英_修复.docx'));

const merged = M._mergeRoles([
  { cn: '何飞', en: '' }, { cn: '', en: 'HE FEI' }, { cn: '何飞', en: 'HE FEI' },
  { cn: '', en: '' }, { cn: '李木子', en: '' }
]);
ok('合并去重（en 归并）', merged.length === 3, merged);
ok('合并后补齐 cn/en', merged.some(function (r) { return r.en === 'HE FEI' && r.cn === '何飞'; }), merged);

console.log('\n通过 ' + pass + ' / 失败 ' + fail);
process.exit(fail ? 1 : 0);
