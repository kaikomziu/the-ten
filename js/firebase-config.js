/* Firebase の設定（仕様書 12章）
 *
 * 匿名認証と Firestore を有効にしたプロジェクトの設定値。
 * 値を空にするとアプリはローカルモード（CPU対戦とコレクションのみ）で動く。
 */
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyB-JiRrIr67LxUX-M-AG03zidvWRYXlnvg",
  authDomain: "theten-38361.firebaseapp.com",
  projectId: "theten-38361",
  storageBucket: "theten-38361.firebasestorage.app",
  messagingSenderId: "1007930242852",
  appId: "1:1007930242852:web:5ed72b84f5f5b4c18be5b1"
};

/* 管理者のプレイヤーID（Ver.3.4）
 *
 * ここに入れたIDの人だけ、設定画面に「いまプレイしている人の名前」が出る。
 * 自分のIDは、オンラインの状態で設定画面のいちばん下に表示される。
 *
 * これは画面の出し分けだけ。名前を実際に読めるかどうかは firestore.rules の
 * isAdmin() が決めるので、そちらにも同じIDを入れてデプロイすること。
 */
window.ADMIN_UIDS = [
  'K6AzbHNRFKZO7LGu1ZQ7bExaAMi1'   // おふとん（制作者）。Ver.3.6 で変更
];
