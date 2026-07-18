# 声ボケ道場

声で3問だけ遊ぶ、一人用の大喜利アプリです。採点やランキングはなく、AI司会がお題を読み、回答に短く反応します。

## 実装済みの範囲

- 3ラウンド固定の状態機械、15秒／30秒タイマー、スキップ、1回だけ再回答、途中終了
- Web Speech API による API キー不要のローカル体験（未対応ブラウザでは文字入力）。回答文の安全確認はアプリサーバー内で行い、OpenAIへ送らない
- OpenAI Realtime API + WebRTC による Live 音声体験
- Push-to-talk。回答中だけマイクトラックを有効化
- サーバー側での短命クライアントシークレット発行、Origin 制限、発行数・同時接続数制限
- 回答モデレーション。回答本文や音声をアプリ側では永続保存しない
- セキュリティヘッダーと、回答を含まない allowlist 方式のテレメトリ

詳細要件は [REQUIREMENTS.md](./REQUIREMENTS.md) を参照してください。

## 起動

Node.js 22 以上を使います。

```bash
npm install
cp .env.example .env
npm run dev
```

ブラウザで `http://127.0.0.1:4173` を開きます。ローカル版は API キーなしで動きます。

OpenAI Live を使う場合のみ、利用者自身が `.env` に `OPENAI_API_KEY` を設定し、token発行を明示的に有効化してください。標準 API キーはサーバーだけが読み込み、ブラウザには短命シークレットだけを渡します。`.env` は Git 管理対象外です。

```dotenv
OPENAI_API_KEY=your_key_here
OOGIRI_TOKEN_MINT_ENABLED=true
```

## 品質確認

```bash
npm run check
```

型検査、ESLint、Vitest、クライアント／サーバーの本番ビルドを順に実行します。

## 制約

- Web Speech API の音声認識可否はブラウザ依存です。未対応時は文字入力を利用してください。
- Web Speech API はブラウザ実装によって外部の音声認識サービスを利用する場合があります。ローカルmodeの回答文をアプリからOpenAIへ送ることはありません。
- マイクは `localhost` または HTTPS でのみ利用できます。
- Stage 0の同時接続枠は短命secret発行後5分間保持する保守的なprocess-local制限です。一般公開向けの課金防御ではありません。
- Realtime のモデル名・イベント仕様が変わった場合は、公式 OpenAI Realtime ドキュメントを確認してください。

## 次段階

A/B/C比較、8〜12名のcontrolled voice value spike、go/no-go reportは、安全なアプリ基盤とは別タスクです。このリポジトリの現段階では実験結果や音声価値を証明したとは表現しません。

## License

ライセンスは未選定です。公開・再配布条件を決めるまでは、既定の著作権状態として扱います。
