/* 파티 게임 공통 틀: 기존 게임(원카드 등)과 똑같은 화면 구성을 만들어 줍니다.
 *   #stage(#menu 5버튼 · #table · #bigmsg) + #setup(입장 창) + #rules + #win
 * theme.js 가 이 구조를 읽어 하단 메뉴 시트·입장 화면·결과 마스코트를 입혀요 (theme.js 는 이 호출 뒤에 불러오세요).
 *
 * const ui = PK.shell({ title, icon, tagline, color, rules:[html...],
 *   modes:[{v:"solo",label:"🤖 혼자 연습"},{v:"online",label:"🌐 온라인"}],
 *   options:[{id:"optN",key:"n",label:"인원",values:[{v:5,label:"5명"}],modes:["solo"],num:true}],
 *   onStart(sel), onNew() })
 * ui.table  게임 화면을 그릴 요소   ui.msg(text, cls)  아래 안내 줄   ui.win(title, desc)  결과 창
 * ui.setup()  입장 창 다시 열기     ui.sel  현재 선택값
 */
window.PK = (function () {
  const $ = (s, r = document) => r.querySelector(s);
  const CSS = `
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;height:100%;overflow:hidden}
body{background:radial-gradient(circle at 50% 40%,#2a2f55 0%,#161a33 60%,#0a0c1a 100%);color:#e8eeff;font-family:system-ui,-apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;user-select:none;touch-action:manipulation}
button{font:inherit;border:0;border-radius:12px;padding:10px 12px;background:#4d7cff;color:#fff;font-weight:700;cursor:pointer}
button:disabled{opacity:.3;cursor:default}button.sec{background:#ffffff22}
#stage{position:fixed;inset:0;display:grid;grid-template-rows:auto minmax(0,1fr) auto;gap:6px;padding:8px}
#menu{display:flex;gap:8px;justify-content:center}
#menu button{width:44px;height:44px;border-radius:50%;padding:0;font-size:19px}
#table{min-height:0;overflow:auto;display:flex;flex-direction:column;gap:10px;align-items:stretch;scrollbar-width:thin}
#bigmsg{white-space:pre-line;min-height:52px;display:flex;align-items:center;justify-content:center;text-align:center;border:3px solid var(--cc,#4d7cff);border-radius:16px;background:#00000066;font-size:clamp(15px,2.2vw,26px);font-weight:800;padding:6px 12px;word-break:keep-all;line-height:1.3}
#bigmsg.bad{color:#ff9a9a}#bigmsg.good{color:#8dffb4}#bigmsg.warn{color:#ffd24d}
.ov{position:fixed;inset:0;background:#06080fee;display:flex;align-items:center;justify-content:center;z-index:50;padding:16px}
.ov.hide{display:none}
#win{top:62px}#menu{position:relative;z-index:60}
.cd{max-height:100%;overflow:auto;background:#1b2747;border:2px solid var(--cc,#4d7cff);border-radius:18px;padding:20px;max-width:420px;width:100%;text-align:center}
.cd h2{margin:0 0 4px}
.opt{display:flex;gap:6px;justify-content:center;margin:6px 0 14px}
.opt button{flex:1;background:#ffffff1a;padding:10px 4px;font-size:14px}.opt button.on{background:var(--cc,#4d7cff)}
.lbl{font-size:13px;opacity:.75;margin-top:10px;text-align:left}
.rules ol{text-align:left;margin:8px 0 10px;padding-left:20px;font-size:13px;line-height:1.6}
`;
  function shell(def) {
    const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    document.documentElement.style.setProperty("--cc", def.color || "#4d7cff");
    document.title = def.title;
    const modes = def.modes || [];
    const sel = { mode: modes[0] ? modes[0].v : "" };
    (def.options || []).forEach(o => { sel[o.key] = o.values[o.def !== undefined ? o.def : 0].v; });
    const opt = (id, vals, cur, df) => `<div class="opt" id="${id}"${df !== undefined ? ` data-for="${df}"` : ""}>${vals.map(x => `<button data-v="${x.v}"${String(x.v) === String(cur) ? ' class="on"' : ""}>${x.label}</button>`).join("")}</div>`;
    const wrap = document.createElement("div");
    wrap.innerHTML = `
<div id="stage"><div id="menu">
 <button class="sec" id="homeBtn" title="게임 목록">🏠</button><button class="sec" id="fsBtn">⛶</button><button class="sec" id="sndBtn" title="효과음">🔊</button><button class="sec" id="ruleBtn">❓</button><button class="sec" id="newBtn">↻</button></div>
 <div id="table"></div><div id="bigmsg"></div></div>
<div class="ov" id="setup"><div class="cd"><h2>${def.icon} ${def.title}</h2>
 <div style="font-size:13px;opacity:.8">${def.tagline || ""}</div>
 ${modes.length > 1 ? `<div class="lbl">모드</div>${opt("optMode", modes, sel.mode)}` : ""}
 ${(def.options || []).map(o => `<div class="lbl" data-for="${(o.modes || []).join(" ")}">${o.label}</div>${opt(o.id, o.values, sel[o.key], (o.modes || []).join(" "))}`).join("")}
 <div id="olNote" style="font-size:12px;color:#ffb3b3;min-height:16px"></div>
 <button id="startBtn" style="width:100%;margin-top:6px;padding:14px">${def.startLabel || "게임 시작"}</button></div></div>
<div class="ov hide" id="rules"><div class="cd rules"><h2>${def.title} 규칙</h2><ol>${def.rules.map(r => `<li>${r}</li>`).join("")}</ol><button id="ruleClose" style="width:100%">닫기</button></div></div>
<div class="ov hide" id="win"><div class="cd"><h2 id="wt"></h2><div id="wd" style="margin:6px 0 14px;line-height:1.6"></div><button id="winView" class="sec" style="width:100%;padding:12px;margin-bottom:8px">👀 결과 자세히 보기</button><button id="againBtn" style="width:100%;padding:14px">다시 하기</button><button id="winHome" class="sec" style="width:100%;padding:14px;margin-top:8px">🏠 게임 선택으로</button></div></div>`;
    const first = document.body.firstChild;
    while (wrap.firstElementChild) document.body.insertBefore(wrap.firstElementChild, first);
    const setupEl = $("#setup"), api = { sel, table: $("#table"), setupEl };
    const syncVis = () => {
      setupEl.querySelectorAll("[data-for]").forEach(e => { const m = e.dataset.for.split(" ").filter(Boolean); e.style.display = !m.length || m.includes(sel.mode) ? "" : "none"; });
    };
    const bindOpt = (id, key, num) => {
      const el = $("#" + id); if (!el) return;
      el.addEventListener("click", e => {
        const b = e.target.closest("button"); if (!b) return;
        el.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
        sel[key] = num ? +b.dataset.v : b.dataset.v; syncVis();
      });
    };
    bindOpt("optMode", "mode");
    (def.options || []).forEach(o => bindOpt(o.id, o.key, o.num));
    syncVis();
    api.setup = () => { $("#win").classList.add("hide"); setupEl.classList.remove("hide"); };
    api.msg = (t, c) => { const b = $("#bigmsg"); b.textContent = t || ""; b.className = c || ""; };
    api.note = t => { $("#olNote").textContent = t || ""; };
    api.win = (title, desc) => { $("#wt").textContent = title; $("#wd").textContent = desc || ""; $("#win").classList.remove("hide"); };
    api.hideWin = () => $("#win").classList.add("hide");
    $("#startBtn").onclick = () => { setupEl.classList.add("hide"); def.onStart && def.onStart(sel); };
    const again = () => { def.onNew && def.onNew(); api.setup(); };
    $("#newBtn").onclick = again; $("#againBtn").onclick = again;
    $("#winView").onclick = () => $("#win").classList.add("hide");
    $("#ruleBtn").onclick = () => $("#rules").classList.remove("hide");
    $("#ruleClose").onclick = () => $("#rules").classList.add("hide");
    $("#homeBtn").onclick = () => { location.href = "../"; };
    $("#winHome").onclick = () => $("#homeBtn").click();
    (function () {
      const d = document, btn = $("#fsBtn"), isFs = () => !!(d.fullscreenElement || d.webkitFullscreenElement);
      btn.onclick = async () => { try { if (isFs()) await (d.exitFullscreen || d.webkitExitFullscreen).call(d); else { const f = d.documentElement.requestFullscreen || d.documentElement.webkitRequestFullscreen; if (!f) throw 0; await f.call(d.documentElement); } } catch (e) { } };
      d.addEventListener("fullscreenchange", () => btn.textContent = isFs() ? "✕" : "⛶");
    })();
    const sb = $("#sndBtn"), on = () => { try { return localStorage.getItem("bgSnd") !== "0"; } catch (e) { return true; } };
    sb.textContent = on() ? "🔊" : "🔇";
    sb.onclick = () => { const v = !on(); try { localStorage.setItem("bgSnd", v ? "1" : "0"); } catch (e) { } if (window.FX) FX.on = v; sb.textContent = v ? "🔊" : "🔇"; };
    return api;
  }
  return { shell };
})();
