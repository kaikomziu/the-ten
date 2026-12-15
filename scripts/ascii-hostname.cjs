// Vercel CLI は PC 名を HTTP ヘッダーに入れるため、PC 名が日本語だとログインで落ちる。
// NODE_OPTIONS=--require でこのファイルを読み込ませ、PC 名だけ英字に見せかける（PC の設定は変えない）。
const os = require("os");
const original = os.hostname;
os.hostname = () => {
  const name = original();
  return /^[\x20-\x7e]*$/.test(name) ? name : "windows-pc";
};
