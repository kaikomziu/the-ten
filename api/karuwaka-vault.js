// かるわかGAMES のアカウントに預けた復元コードの出し入れ（Ver.8.3）。中身は github-vault.js と同じ
'use strict';
const { handler } = require('./github-vault');

module.exports = handler({
  cookie: 'tt_kg', get: 'tt_kg_get', put: 'tt_kg_put', del: 'tt_kg_del',
  args: (s) => ({ p_sub: s.id }), putArgs: (s) => ({ p_sub: s.id, p_name: s.login })
});
