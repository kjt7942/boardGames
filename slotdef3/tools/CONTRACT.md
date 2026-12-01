# 슬롯 디펜스 3 — 100웨이브 확장 공통 계약

모든 워커는 이 계약을 지킨다. 서로 다른 파일을 담당하므로 이 계약의 이름·경로·ID가 유일한 접점이다.
**커밋·푸시는 하지 않는다.** 자신의 담당 파일만 수정한다. 설계 변경이 필요하면 지휘(Claude)에게 `ask`로 묻는다.

## 목표
- 웨이브 1~100을 모두 플레이할 수 있게 한다. **100웨이브 최종 보스를 잡으면 클리어로 종료**(무한 모드 폐지). 최고 기록은 유지.
- 10웨이브마다 새 전장(스테이지)으로 넘어가고, 스테이지마다 새로운 적이 나온다.

## 스테이지 표 (S = floor(w/10)+1, w는 0부터 시작하는 웨이브 인덱스, 화면 표기는 w+1)
| S | 웨이브(표기) | key | 이름 | 일반 적 a / b | 중간 보스(5번째 웨이브) m | 스테이지 보스(10번째 웨이브) k |
|---|---|---|---|---|---|---|
| 1 | 1–10 | forest | 가을 숲 | 기존 e1~e8 | j1 심판관(5) | b1 마왕(10) |
| 2 | 11–20 | dungeon | 던전 | 기존 d1~d5 | j2 미노타우로스(15) | b2 던전 드래곤(20) |
| 3 | 21–30 | volcano | 화산 | x3a 불꽃 도마뱀 / x3b 용암 골렘 | x3m 화염 거인(25) | x3k 이프리트(30) |
| 4 | 31–40 | frost | 설원 | x4a 서리 늑대 / x4b 얼음 정령 | x4m 설인(35) | x4k 서리 여왕(40) |
| 5 | 41–50 | desert | 사막 유적 | x5a 모래 전갈 / x5b 미라 전사 | x5m 스핑크스 수호자(45) | x5k 파라오(50) |
| 6 | 51–60 | swamp | 독 늪 | x6a 독 두꺼비 / x6b 부패 좀비 | x6m 썩은 고목(55) | x6k 늪 히드라(60) |
| 7 | 61–70 | storm | 폭풍 하늘 성채 | x7a 하피 / x7b 번개 정령 | x7m 천둥 매(65) | x7k 폭풍 거인(70) |
| 8 | 71–80 | crystal | 수정 동굴 | x8a 수정 거미 / x8b 빛의 정령 | x8m 수정 거신(75) | x8k 수정 바실리스크(80) |
| 9 | 81–90 | abyss | 심연 지옥 | x9a 임프 / x9b 지옥견 | x9m 악마 기사(85) | x9k 심연 군주(90) |
| 10 | 91–100 | void | 공허의 옥좌 | x10a 공허 감시자 / x10b 타락 천사 | x10m 몰락한 대천사(95) | x10k 공허의 왕(100, 최종 보스) |

- 보스(m, k, 기존 j*/b*)는 `leak:99`(뚫리면 즉시 패배). 일반 적은 leak 1~2.
- 스테이지 1·2의 보스·웨이브 구성은 유지해도 되나, 밸런스상 필요하면 엔진 워커가 조정한다.

## 엔진이 내보내는 API (engine.js, `SD2`) — UI 워커가 이를 사용
- `WAVES_N = 100`
- `STAGES`: `[{n:1, key:"forest", name:"가을 숲", from:0, to:9}, ...]` (from/to는 웨이브 인덱스, 포함)
- `stageOf(w)` → 해당 STAGES 항목
- `ENEMIES[id]` = `{id,name,hp,atk,def,spd,rng,mv,leak, ...}` (모든 x* 포함). 새 능력이 있으면 `ability` 필드(문자열)와 `ENEMY_ABILITIES = {키: "설명"}`.
- `waveSpec(w)`는 0~99만 정의. 100웨이브 클리어 시 `S.cleared = 1`, 이후 더 진행하지 않는다.

## 아트 파일 경로
- 스테이지 세로 배경(전체 화면): `slotdef3/img/ui3/stage_bg_{key}.webp` — 1080×2340 불투명 WebP
- 전장 배경: `slotdef3/img/bg_field_{key}.webp` — 1080×1800 불투명 WebP
- 적 스프라이트: `slotdef3/img/enemies/{id}.webp` — 256×256 알파 투명 WebP, 정지 그림(애니 시트 없음)
- 기존 숲은 `ui3/stage_bg.webp`+`bg_field_phone.webp`, 던전은 `ui3/stage_bg_dungeon.webp`+`bg_field_dungeon.webp` 그대로 쓴다.
- key 목록: volcano, frost, desert, swamp, storm, crystal, abyss, void

## 담당 파일 (겹치지 않게)
- 엔진 워커: `slotdef3/engine.js`, `slotdef3/tools/*` (CONTRACT.md 제외)
- UI 워커: `slotdef3/index.html`, `slotdef3/theme.css`(및 필요 시 `../theme.css`·`../partykit.js`의 슬롯디펜스3 관련 부분만)
- 아트 워커: 자신에게 배정된 `slotdef3/img/...` 파일과 자신의 메모 파일만
- 저장 호환: 세이브 키/버전 값은 UI 워커가 `slotdef3.save.v4` 로 올린다(구 세이브 무시).
