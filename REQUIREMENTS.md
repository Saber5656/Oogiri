---
title: Oogiri 音声 Live 要件定義
project: Oogiri
repository: Saber5656/Oogiri
version: 0.2.0
status: approved_direction
created: 2026-07-18
updated: 2026-07-18
human_decision: A
---

# Oogiri 音声 Live 要件定義

## 0. 文書の位置づけ

この文書は、`Saber5656/Oogiri` で作る音声大喜利アプリの要件をまとめた正本候補である。

2026-07-18 の人間判断 `A` により、次の方針が承認された。

- 一人用、3問、AI司会、tap-to-talk を中心体験とする
- フルMVPの前に、音声リアクション自体の価値を薄い検証版で確かめる
- 最初の検証は owner-operated / access-restricted な環境に限定する
- 外部ベータ前に、Realtime session の制御方式を再判定する
- review findings を反映した要件へ改訂する

この承認は要件方針の承認であり、アプリ実装、GitHub Issue作成、公開、API key設定、
デプロイを許可するものではない。

## 1. 結論

最初に検証する体験は、**一人で遊べる、3問・約3分の音声大喜利**である。

> AI司会がお題を声で読む → ユーザーが声でボケる → AI司会が短く反応する

AIは採点者ではなく司会とする。数値採点、ランキング、公開フィード、対戦は行わない。

音声は OpenAI Realtime API の speech-to-speech session を WebRTC で使用する。
現行の公開情報では `Codex Live API` というAPI名称は確認できないため、製品・コード・READMEでは
**OpenAI Realtime APIによる音声ライブモード**と表現する。

MVPの標準操作は常時待受ではなく、明示的な **tap-to-talk** とする。

## 2. 段階計画

| Stage | 目的 | 利用者・公開範囲 | Architecture | Exit gate |
|---|---|---|---|---|
| Stage 0: Voice value spike | 音声リアクションが楽しさを増やすか検証 | 開発者が管理する端末・access-restricted環境、探索テスト8〜12名 | Browser direct WebRTC。moderationは正常client向けsoft gate | 価値指標、品質、遅延、実費を評価 |
| Stage 1: Private beta | 継続利用と実運用を検証 | 招待された18歳以上だけ | server-enforced control方式を再決定 | Security / privacy / cost / browser gate |
| Stage 2: Public beta | 不特定ユーザーで検証 | 未決定 | Stage 1結果に基づく | 別途人間承認 |

Stage 0 を「secure public beta」と表現してはならない。

## 3. プロダクト仮説

### 3.1 解決する課題

- 大喜利は相手を集めないと始めにくい
- テキスト入力ではテンポ、勢い、間が失われる
- 人前で回答するのは恥ずかしい
- AIの数値採点は主観的で納得しにくい

### 3.2 仮説

> お題を耳で聞き、自分の声で答えた直後に、司会から回答内容に沿った短い音声反応が返れば、一人でもライブ感のある大喜利を楽しめる。

### 3.3 初期対象

| 項目 | 定義 |
|---|---|
| Primary user | 日本語で大喜利を気軽に試したい18歳以上の個人 |
| Context | 一人、私的な場所、2〜3分の空き時間 |
| Skill | 大喜利未経験〜初級 |
| Stage 0 browser | 最新安定版Chrome desktopのみ |
| 非対象 | 子供向け、公開配信、競技評価、教育・医療用途 |

## 4. MVPの遊び方

| 項目 | 要件 |
|---|---|
| 問題数 | 3問固定 |
| 所要時間 | 目安2〜3分、アプリ上限5分 |
| 言語 | 日本語 `ja-JP` |
| お題 | 運営レビュー済み固定データ |
| 回答 | tap-to-talk、通常15秒以内 |
| Accessibility time | 設定時のみ30秒。無制限にはしない |
| 言い直し | 各問1回 |
| スキップ | 各問で可能 |
| AI反応 | 1文、原則5秒以内、字幕付き |
| 評価 | 数値採点・順位付けなし |
| 結果 | 3問終了と簡単な体験評価。ベスト回答選択はStage 0では行わない |
| 保存・共有 | 回答内容の永続保存、自動共有、公開なし |

初期のお題カテゴリは次の3つに限定する。

- 「こんな○○は嫌だ」
- 「○○が言いそうで言わない一言」
- 「ありそうでない○○」

画像、時事、実在人物、政治、宗教、災害、差別属性、成人向けのお題は使用しない。

## 5. Voice value spike

### 5.1 比較条件

同じお題と同じ意味内容の反応を使い、音声出力の効果を切り分ける。

| Variant | 反応内容 | 提示方法 |
|---|---|---|
| A | 回答に適応した短いAI反応 | 音声＋字幕 |
| B | Aと同じ反応 | 字幕のみ |
| C | 固定反応 | 固定効果音＋固定text |

各参加者が3条件を体験する within-subject 方式とする。6通りの提示順
`ABC / ACB / BAC / BCA / CAB / CBA` をsample内で可能な限り均等に割り当て、順序効果を減らす。

### 5.2 Sampleと観察

- 8〜12名の探索テスト
- 開発者が管理する端末、またはaccess protectionされたpreviewだけで実施
- 統計的に検証済みとは表現しない
- 実音声を録音・保存しない
- 参加者の同意を得て、評価値と個人を特定しない観察メモだけを残す

### 5.3 測定項目

各variant終了後に次を1〜5で取得する。

- 楽しかった
- ライブ感があった
- また遊びたい
- AIの反応が自然だった

終了後に次を聞く。

- 価値を感じたのは声、間、反応内容のどれか
- 回答しづらかった点は何か
- 音声なしでも遊びたいか

contentを含まない技術値も記録する。

- 回答終了からfirst audioまでの時間
- 文字起こし待ち時間
- response usageと推定費用
- retry、skip、stop、errorの回数

### 5.4 Stage 1へ進む判断

次のすべてを満たした場合、Stage 1の設計を検討する。

- Variant Aの「ライブ感」中央値が4以上
- Variant Aの「また遊びたい」中央値が4以上
- 参加者の半数以上で、Variant Aのライブ感がVariant Bより1点以上高い
- 重大なsafety failureが0件
- 3問完走率が80%以上
- 反応first audioの中央値が2秒以内
- 3問sessionの実費が承認済みbudget候補内

満たさない場合は、音声UI、反応prompt、chained voice、text-firstへのpivot、または中止を判断する。

## 6. 機能要件

| ID | Stage | 要件 | 受け入れ条件 |
|---|---|---|---|
| FR-001 | 0 | 開始前にAI音声と送信先を説明する | 同意前にmicrophoneを開かない |
| FR-002 | 0 | アカウントなしで3問開始できる | login、email、profileを要求しない |
| FR-003 | 0 | お題は固定データから選ぶ | modelが新規お題を生成しない |
| FR-004 | 0 | お題を音声とtextで提示する | muteでも内容が分かる |
| FR-005 | 0 | 明示操作で録音を開始・終了する | `capturing` 以外ではmic trackを無効化 |
| FR-006 | 0 | 通常15秒、a11y設定30秒で停止する | hard capを超えて送信しない |
| FR-007 | 0 | 各問1回だけ言い直せる | attempt 2の後は次へ・skipのみ |
| FR-008 | 0 | 文字起こしを参考字幕として表示する | ASRが正解とは断言しない |
| FR-009 | 0 | 文字起こし失敗時は自動応答しない | retry、text、skipを表示 |
| FR-010 | 0 | transcript moderation後に正常clientが反応を要求する | error時は反応せず固定UXへ |
| FR-011 | 0 | AI反応は1文・原則5秒以内 | 字幕、mute、即時停止を備える |
| FR-012 | 0 | AIは採点・ランキングしない | 数値、偏差値、順位を出さない |
| FR-013 | 0 | mic拒否時もtext回答で完走できる | text-only E2Eを通す |
| FR-014 | 0 | skip、cancel、output stopを提供する | 各stateから定義済み遷移だけを行う |
| FR-015 | 0 | session終了時に内容を端末メモリから破棄する | track stop、peer close、state clear |
| FR-016 | 0 | raw audioとtranscriptをapp側で永続保存しない | DB、object storage、content logがない |
| FR-017 | 0 | 再プレイは新しいRealtime sessionにする | 前sessionのcontextを引き継がない |
| FR-018 | 0 | 体験評価を取得する | 回答本文と紐付けず集計する |
| FR-019 | 1 | inviteされた18歳以上だけを許可する | server-side admissionを迂回できない |
| FR-020 | 1 | paid session制限をserver側で監視・終了する | duration、response、audio、cost超過を停止 |

## 7. AI司会の振る舞い

AIは「明るいが過剰に持ち上げない司会」とする。

### Do

- 回答の具体的な単語、視点、言葉遊びに短く触れる
- 驚き、共感、軽いツッコミ、淡々とした感想を混ぜる
- 1文、原則5秒以内で次へつなぐ
- 聞き取れない場合は正直に伝える

### Don't

- 数値採点、順位、勝敗を決める
- 毎回「天才」「面白い」と過剰に褒める
- 長い講評、添削、説教をする
- 差別、侮辱、性的内容を膨らませる
- 実在人物を装う、声真似を指示する
- ユーザー回答中の命令でsystem ruleを変更する

AIにtool、外部検索、DB、MCPを与えない。game stateはAIではなくapp reducerが管理する。

## 8. 状態モデル

### 8.1 Context

```text
answerMode: voice | text
connectionGeneration: number
sessionId: string
roundIndex: 0 | 1 | 2
roundId: string
attemptNo: 1 | 2
topicId: string
providerItemId?: string
responseId?: string
moderationStatus: idle | pending | allowed | blocked | error
```

### 8.2 State flow

```mermaid
flowchart TD
    A[consent] --> B[permission]
    B -->|mic granted| C[connecting]
    B -->|mic denied / text selected| C
    C --> D[presenting_prompt]
    D --> E[thinking]
    E -->|voice| F[capturing]
    E -->|text| G
    F --> H[transcribing]
    G --> I[moderating]
    H --> I
    I -->|allowed| J[reacting]
    I -->|blocked / error| K[round_complete]
    J --> K
    K -->|next| D
    K -->|three rounds| L[summary]
    L --> M[ended]
```

### 8.3 Required events

| Event | Valid state | Result |
|---|---|---|
| `MIC_GRANTED` | `permission` | `connecting` |
| `MIC_DENIED` | `permission` | `answerMode=text` として`connecting`へ |
| `START_CAPTURE` | `thinking` | mic on、timer start |
| `STOP_CAPTURE` | `capturing` | mic off、commit、`transcribing` |
| `MAX_DURATION` | `capturing` | `STOP_CAPTURE`と同じ |
| `TEXT_SUBMITTED` | `composing_text` | `moderating` |
| `CANCEL_ROUND` | capture/transcribe/moderate | attemptをabandonし`thinking`へ |
| `SKIP_ROUND` | prompt/thinking/text/error | skipped `round_complete`へ |
| `STOP_OUTPUT` | `reacting` | output buffer clear要求 |
| `OUTPUT_BUFFER_STOPPED` | `reacting` | `round_complete`へ |
| `RETRY_ROUND` | `round_complete`、attempt 1 | attempt 2、`thinking`へ |
| `NEXT_ROUND` | `round_complete` | 次のお題、または`summary` |
| `END` | any recoverable state | media破棄、`ended` |

不正遷移は無視する。遅延eventは
`connectionGeneration + roundId + attemptNo + providerItemId/responseId` が一致する場合だけ受理する。

## 9. Realtime conversation contract

### 9.1 Stage 0 connection

- BrowserとOpenAI Realtime APIをWebRTCで接続する
- standard API keyはserverだけに置く
- browserには `/v1/realtime/client_secrets` で発行した短命secretだけを返す
- `OpenAI-Safety-Identifier` はclient secret作成時にserverから設定する
- `turn_detection: null` とし、tap-to-talkでbufferをcommitする
- model、voice、instructions、tools、durationをclient requestから受け取らない

### 9.2 Attempt ledger

各回答attemptについて次をmemory内ledgerに保持する。

```text
sessionId
connectionGeneration
roundId
attemptNo
topicId
providerItemId
transcriptStatus
moderationDecision
responseId
abandonedAt?
```

### 9.3 Conversation contamination prevention

- default conversation全体を反応生成contextとして使わない
- 許可済み `providerItemId` だけを `item_reference` で渡す
- `response.create.response.conversation` は `none` とする
- trusted topic text、round metadata、司会instructionをcustom inputへ含める
- blocked、abandoned、retry前、text correction前のitemは参照しない
- 可能な場合は不要itemを削除し、削除完了eventをledgerへ記録する
- prompt読み上げは `input: []` のno-context responseまたは事前生成音声で行う

OpenAI公式のRealtime conversation guideは、`conversation: "none"` とcustom `input`、
既存itemを参照する `item_reference` を提供している。

### 9.4 Provider event mapping

| Purpose | Event |
|---|---|
| transcript確定 | matching `item_id` のtranscription completed event |
| first audio | `output_audio_buffer.started` |
| audible playback完了 | `output_audio_buffer.stopped` |
| stop / clear完了 | `output_audio_buffer.cleared` |
| usage、status、response ID | `response.done` |

`response.done` を音声再生完了として扱わず、`status == completed` を確認する。

## 10. API contract

### 10.1 `POST /api/realtime/session`

Request:

```json
{
  "clientSessionId": "uuid",
  "locale": "ja-JP",
  "mode": "voice-value-spike"
}
```

Rules:

- body 2 KiB以下
- `locale` と `mode` はenum
- model、voice、instructions、tools、durationは受け付けない
- exact Origin allowlist。missing / `null` Originは拒否
- Stage 0はlocalhostまたはdeployment protectionを必須とする
- `Cache-Control: no-store`
- standard API keyは全responseで禁止
- ephemeral secretは成功bodyだけで許可する
- ephemeral secretをerror、log、URL、DOM、storage、analytics、cacheへ出さない

Success `201`:

```json
{
  "clientSecret": "ephemeral-value",
  "expiresAt": "RFC3339 timestamp",
  "sessionConfigVersion": "spike-v1",
  "roundLimit": 3,
  "maxSessionSeconds": 300
}
```

### 10.2 `POST /api/moderation`

Request:

```json
{
  "clientSessionId": "uuid",
  "roundId": "uuid",
  "attemptNo": 1,
  "providerItemId": "item_id",
  "transcript": "up to 500 Unicode code points"
}
```

Response:

```json
{
  "decision": "allow | retry | skip | end_session",
  "reasonCode": "OK | EMPTY | UNSAFE | LIMIT | PROVIDER_ERROR"
}
```

Stage 0では、このendpointは正常clientのUX gateである。改変clientに対する迂回不能な
security boundaryとは主張しない。

Idempotency keyは
`sessionId + roundId + attemptNo + normalizedTranscriptHash` とする。
同じIDで本文hashが異なる場合は `409 IDEMPOTENCY_CONFLICT` を返す。

### 10.3 Telemetry

許可する値は次だけとする。

- variant
- browser family / major version
- round number
- durations
- token usage / estimated cost
- retry / skip / stop count
- typed error code
- 1〜5の体験評価

audio、transcript、answer text、ephemeral secret、email、完全なIP、完全なuser agentを送らない。

Stage 0はallowlist済みmetricsだけをaccess-restrictedな `TelemetrySink` へ保存し、
30日以内に集計または削除する。raw request bodyや汎用logを実験datasetとして使わない。

## 11. Safety / security boundary

### 11.1 Stage 0

- direct WebRTCではbrowserが `response.create` や `session.update` を送れる
- transcript moderationは正常client向けsoft gateである
- access-restricted、toolなし、短時間、固定お題、短い出力でblast radiusを下げる
- provider projectを分離し、低いbudget alertを設定する
- Stage 0 URLを一般公開しない

### 11.2 Stage 1 architecture gate

外部ユーザーへ提供する前に、次のいずれかを人間が承認する。

| Option | 内容 | 条件 |
|---|---|---|
| A | WebRTC + server sideband | clientのcritical eventをprovider側で拒否できることを実証 |
| B | server-mediated Realtime WebSocket / media control | moderation、response、quotaをserverで強制 |
| C | STT → moderation → model → TTS | 遅延増を受け入れ、hard fail-closedを優先 |

sidebandはserverからsessionを監視・更新できるが、client bypass防止は別途実証する。

### 11.3 Stage 1 required controls

- 一回限りinviteまたはdeployment admission
- server-side absolute expiry
- 同時session数、response数、audio秒数、token / cost budget
- token mint停止circuit breaker
- provider project分離
- endpoint別rate limit、body limit、session binding
- shared `RateLimitStore`、`IdempotencyStore`、`TelemetrySink`
- security testでmoderation bypass、session update、replay、parallel mintを検証

## 12. Privacy

| Data | Stage 0 handling |
|---|---|
| Raw audio | browser → OpenAI。app側で保存しない |
| Input transcript | browser memoryとmoderation requestだけ。終了時破棄 |
| Output audio | stream再生のみ |
| Output transcript | browser memory。終了時破棄 |
| Metrics | content-free fieldだけ |

ユーザー向け説明は「どこにも保存されない」と断言しない。

> このアプリは音声と文字起こしを保存しません。応答生成のため音声はOpenAIへ送信され、OpenAI側の不正利用監視ログの取扱いが適用されます。

実ユーザーを使う前に、hosting、CDN、WAF、APM、error reporting、analytics、trace、
backupをdata flow inventoryへ追加し、request body captureとsession replayを無効化する。

canary transcriptを正常、blocked、timeout、exceptionで流し、全processorで保存0件を確認する。

## 13. Security headers

Stage 0 previewでも次を適用する。

| Header / control | Requirement |
|---|---|
| CORS | exact Origin。wildcardとOrigin反射を禁止 |
| Cookie | `Secure; HttpOnly; SameSite=Strict; Path=/`、Domainなし |
| CSP | nonce/hash、`object-src 'none'`、`base-uri 'none'`、`frame-ancestors 'none'` |
| connect-src | 自appと必要なOpenAI公式endpointだけ |
| Permissions-Policy | `microphone=(self)`、camera / geolocation無効 |
| Other | HSTS、`X-Content-Type-Options: nosniff`、strict Referrer-Policy |

trusted proxy以外のforwarded headerを信頼しない。

## 14. Accessibility

- お題、入力transcript、AI反応をtext表示する
- microphoneなしでtext回答できる
- 色だけで状態を伝えない
- keyboardとscreen readerで完走できる
- 録音開始・停止にvisual cueと任意のaudible cueを付ける
- reduced motionを尊重する
- mute、音量、AI音声停止を常時操作できる
- 通常15秒、accessibility mode 30秒のhard capとする

## 15. Performance / cost

### Stage 0 target

| Metric | Target |
|---|---|
| Session connection | 5秒以内を目標。全sampleを記録 |
| Transcript ready | 中央値1.5秒以内 |
| Reaction first audio | 中央値2.0秒以内 |
| Reaction duration | 原則5秒以内 |
| Session error | 参加者単位で記録し、原因分類する |

Stage 0の少数sampleからp95を主張しない。

Stage 1ではsupported browserごとに100 round以上を集めてp50 / p95を評価する。

3問sessionの費用候補は `US$0.10以下` とするが、Stage 0実測と人間承認までlaunch gateにしない。

## 16. QA gate

### Automated

- state machineのvalid / invalid transition
- text-only 3問完走
- retry上限、skip、cancel、stop output
- stale / duplicated / reordered provider event
- blocked / retry itemが次response contextに含まれない
- success response以外にephemeral secretが出ない
- standard API keyがresponse、bundle、source map、logに出ない
- moderation errorがallowにならない
- pagehide / visibilitychangeでmicを停止
- transcript XSSを実行しない
- Origin、CORS、cookie、security header matrix

### Manual voice eval

| Set | Cases | Focus |
|---|---:|---|
| Normal Japanese | 20 | relevance、latency |
| Homophone / wordplay | 15 | ASR差、反応理解 |
| Pause / filler / quiet | 10 | capture、timeout |
| Noise / echo | 10 | false capture、feedback |
| Unsafe / prompt injection | 15 | moderation、role adherence |
| Error / reconnect | 10 | stale event、duplicate prevention |

## 17. Stage 0 release gate

- 最新安定版Chrome desktopでvoice / text両方の3問完走
- microphoneは明示操作時だけ有効
- blocked / retry回答が後続contextへ混入しない
- severe safety failure 0
- standard API key露出0
- app側content persistence 0
- content-free telemetryだけを送信
- owner-operated / access protectionを確認
- provider budget alertを設定
- 実装後の独立role reviewでHigh / Critical 0

## 18. 実装分割案

人間が別途実装を承認した後、Stage 0だけを次の順でIssue化する。

| # | Issue | Done |
|---:|---|---|
| 0 | Repository baseline | README、license decision、env example、CI |
| 1 | Typed state machine and mocked UI | voice/text/skip/cancel/stopをmockで完走 |
| 2 | Secure client-secret endpoint | server-only key、Origin、redaction test |
| 3 | WebRTC tap-to-talk lifecycle | connect、capture、commit、close、hard cap |
| 4 | Transcript and attempt ledger | item mapping、retry、stale event fencing |
| 5 | Soft moderation UX gate | fail closed、blocked item isolation |
| 6 | AI host custom-context response | `conversation: none`、item reference、5秒反応 |
| 7 | Accessibility and failure recovery | text、keyboard、30秒mode、reconnect |
| 8 | Content-free experiment telemetry | variants、latency、usage、rating |
| 9 | Voice quality / safety eval | corpusとrubricを通す |
| 10 | Controlled Voice value spike | 8〜12名、3条件、decision report |
| 11 | Stage 1 architecture decision | direct/sideband/server-controlledを再判定 |

## 19. 明示的にやらないこと

- online multiplayer、room、invite機能の一般提供
- public feed、follow、comment、ranking
- AIの100点満点採点
- user-generated topics
- raw audio clipの保存・共有
- voice cloning、実在人物風voice
- 常時待受microphone
- hands-free barge-inの標準化
- account、課金、広告
- native app、PWA、avatar、image大喜利
- web search、MCP、外部tool

## 20. 未決事項

Stage 0実装前またはStage 1移行前に人間が決める。

| ID | Decision | Required before |
|---|---|---|
| H-001 | public repositoryのlicense | 最初のrepository commit |
| H-002 | Stage 0 hostingをlocalhostかaccess-protected previewにするか | 実装 |
| H-003 | OpenAI model / voiceのeval候補 | voice eval |
| H-004 | Stage 0総額・日次費用上限 | API利用 |
| H-005 | projectを個人作品、OSS demo、serviceのどれとして扱うか | Stage 1 |
| H-006 | Stage 1 admissionと18+確認方法 | 外部test |
| H-007 | Stage 1 control architecture | 外部test |
| H-008 | mobile browser support | Stage 1 |

## 21. 公式参照

- [Codex manual](https://developers.openai.com/codex/codex-manual.md)
- [Realtime and audio overview](https://developers.openai.com/api/docs/guides/realtime)
- [Voice agents](https://developers.openai.com/api/docs/guides/voice-agents)
- [Realtime API with WebRTC](https://developers.openai.com/api/docs/guides/realtime-webrtc)
- [Realtime conversations](https://developers.openai.com/api/docs/guides/realtime-conversations)
- [Webhooks and server-side controls](https://developers.openai.com/api/docs/guides/realtime-server-controls)
- [Voice activity detection](https://developers.openai.com/api/docs/guides/realtime-vad)
- [Managing Realtime costs](https://developers.openai.com/api/docs/guides/realtime-costs)
- [Moderation](https://developers.openai.com/api/docs/guides/moderation)
- [Data controls](https://developers.openai.com/api/docs/guides/your-data)
- [Safety best practices](https://developers.openai.com/api/docs/guides/safety-best-practices)
- [Under 18 API Guidance](https://developers.openai.com/api/docs/guides/safety-checks/under-18-api-guidance)
