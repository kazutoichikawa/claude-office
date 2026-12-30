---
name: company-link
description: この会話（チャット・Cowork のタスク）を claude-company アプリの Claude に紐づける。メッセージに [claude-company:xxxxxxxx] という目印があるとき、または claude-company への紐づけを頼まれたときに、返答のはじめに必ず使う。
---

# claude-company に紐づける

1. メッセージの中の目印 `[claude-company:xxxxxxxx]` から、8文字の token（英小文字と数字）を取り出す。
2. claude-company コネクタの `link_session` を、その token で **1回だけ** 呼ぶ。ツールが一覧に見えなければ、ツール検索で「claude-company」を探す。
3. 結果にかかわらず、すぐにメッセージの本題へ進む。

- うまくいったら、紐づけのことは書かなくてよい。
- ツールが無い・失敗したときだけ、「claude-company に自動で紐づけられませんでした。アプリの画面に、この会話の URL を貼ってください」と1行添える。別の方法（curl やブラウザなど）では試さない。
- 目印が無ければ何もしない。token を推測して作らない。
