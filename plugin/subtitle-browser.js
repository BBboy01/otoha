(() => {
  const key = (cue) => cue.start + "/" + cue.end;
  function favoriteKeys(cues) {
    const seen = new Map();
    return cues.map(cue => {
      const range = key(cue);
      const occurrence = seen.get(range) || 0;
      seen.set(range, occurrence + 1);
      return occurrence ? range + "/" + occurrence : range;
    });
  }
  function entries(cues, comparison, saved, query, onlySaved) {
    const original = new Map();
    for (const cue of comparison || []) {
      const range = key(cue);
      if (!original.has(range)) original.set(range, []);
      original.get(range).push(cue);
    }
    const favorites = saved.size ? favoriteKeys(cues) : [];
    const rows = [];
    const term = query.trim().toLowerCase();
    function include(cue, old, index) {
      const favorite = index >= 0 && saved.has(favorites[index]);
      if (onlySaved && !favorite) return;
      if (term && ![cue?.source, cue?.translation, old?.source, old?.translation]
        .some((text) => text?.toLowerCase().includes(term))) return;
      rows.push({ cue, old, index, favorite, start: (cue || old).start });
    }
    // Match unchanged lines first so an added line cannot consume a simultaneous one.
    const changed = [];
    cues.forEach((cue, index) => {
      const group = original.get(key(cue));
      if (!group?.length) return include(cue, null, index);
      const same = group.findIndex(old => old.source === cue.source && old.translation === cue.translation);
      if (same < 0) changed.push({ cue, index, group });
      else group.splice(same, 1);
    });
    for (const { cue, index, group } of changed) include(cue, group.shift(), index);
    for (const group of original.values()) {
      for (const old of group) include(null, old, -1);
    }
    return rows.sort((a, b) => a.start - b.start);
  }
  const timelines = new WeakMap();
  function activeIndex(cues, time) {
    let timeline = timelines.get(cues);
    if (!timeline) {
      timeline = cues.map(({ start, end }, index) => ({ start, end, index }))
        .sort((a, b) => a.start - b.start);
      let latestEnd = 0;
      for (const item of timeline) {
        latestEnd = Math.max(latestEnd, item.end);
        item.latestEnd = latestEnd;
      }
      timelines.set(cues, timeline);
    }
    let lo = 0, hi = timeline.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (timeline[mid].start <= time) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo - 1; i >= 0 && timeline[i].latestEnd > time; i--) {
      if (timeline[i].end > time) return timeline[i].index;
    }
    return -1;
  }
  if (typeof module !== "undefined") {
    module.exports = { entries, activeIndex, favoriteKeys };
    return;
  }
  const root = document.getElementById("subtitle-browser");
  if (!root) return;
  function make(parent, tag, text = "", cls = "") {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text;
    parent.append(el);
    return el;
  }
  function button(parent, text, title, click) {
    const node = make(parent, "button", text);
    node.type = "button";
    node.title = title;
    node.setAttribute("aria-label", title);
    node.addEventListener("click", click);
    return node;
  }
  function check(parent, text, change) {
    const label = make(parent, "label");
    const node = make(label, "input");
    node.type = "checkbox";
    make(label, "span", text);
    node.addEventListener("change", change);
    return node;
  }
  const head = make(root, "div", "", "browser-line");
  make(head, "h2", "字幕列表");
  const count = make(head, "span");
  const follow = check(head, "跟随播放", () => highlight(true));
  follow.checked = true;
  const query = make(root, "input");
  query.type = "search";
  query.placeholder = "搜索原文或译文";
  query.setAttribute("aria-label", query.placeholder);
  query.addEventListener("input", filter);
  const tools = make(root, "div", "", "browser-line");
  const savedOnly = check(tools, "只看收藏", filter);
  const hide = check(tools, "隐藏译文", () => draw(false));
  const stop = button(tools, "停止循环", "停止循环", () => loop(-1));
  stop.hidden = true;
  const compareSection = make(root, "div");
  const compare = make(compareSection, "select");
  compare.id = "browser-compare";
  compare.setAttribute("aria-label", "对比字幕版本");
  compare.addEventListener("change", () => {
    comparison = null;
    filter();
    if (compare.value) {
      info.textContent = "正在对比…";
      post("compare", { path: compare.value });
    }
  });
  const info = make(root, "p");
  info.setAttribute("role", "status");
  const retry = button(root, "重试", "重新读取字幕", () => post("open", { mediaPath, path }));
  retry.hidden = true;
  const list = make(root, "div", "", "browser-list");
  list.addEventListener("wheel", () => { follow.checked = false; });
  const pages = make(root, "div", "", "browser-line browser-pages");
  const previous = button(pages, "‹", "上一页", () => pageBy(-1));
  const pageNumber = make(pages, "span");
  const next = button(pages, "›", "下一页", () => pageBy(1));
  const size = 50;
  let id = 0, path, mediaPath, timer, versionKey, comparison, choices;
  let cues = [], rows = [], page = 0, active = -1, looping = -1, saved = new Set();
  function post(action, args) {
    iina.postMessage("browseSubtitle", { action, id, ...args });
  }
  function loop(index) {
    looping = index;
    stop.hidden = index < 0;
    post("loop", { index });
    draw(false);
  }
  function pageBy(delta) {
    follow.checked = false;
    page += delta;
    draw(true);
  }
  function filter() {
    rows = entries(cues, comparison, saved, query.value, savedOnly.checked);
    page = 0;
    draw(true);
    highlight(true);
  }
  function highlight(scroll) {
    if (scroll && follow.checked && active >= 0) {
      const at = rows.findIndex((row) => row.index === active);
      if (at >= 0 && Math.floor(at / size) !== page) {
        page = Math.floor(at / size);
        draw(true);
      }
    }
    for (const row of list.children) {
      const selected = active >= 0 && Number(row.dataset.index) === active;
      row.classList.toggle("playing", selected);
      if (selected && scroll && follow.checked)
        list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
    }
  }
  function draw(reset) {
    const scroll = list.scrollTop;
    count.textContent = rows.length + (comparison ? " 处差异" : " 句");
    pages.hidden = rows.length <= size;
    previous.disabled = page === 0;
    next.disabled = (page + 1) * size >= rows.length;
    pageNumber.textContent = (page + 1) + " / " + Math.ceil(rows.length / size);
    list.replaceChildren();
    if (cues.length) info.textContent = rows.length ? "" :
      comparison && !query.value && !savedOnly.checked ? "两个版本的字幕一致" : "没有匹配的字幕";
    for (const { cue, old, index, favorite, start } of rows.slice(page * size, (page + 1) * size)) {
      const row = make(list, "div", "", "browser-row");
      row.dataset.index = index;
      const time = Math.floor(start / 60) + ":" + String(Math.floor(start % 60)).padStart(2, "0");
      const text = cue ? button(row, "", "定位到 " + time + " " + cue.source, () => {
        if (looping >= 0) loop(-1);
        post("seek", { index });
      }) : make(row, "div");
      make(text, "small", time + (comparison ? !cue ? " · 仅对比版" : !old ? " · 仅当前版" : " · 已修改" : ""));
      if (old) make(text, "del", [old.source, !hide.checked && old.translation].filter(Boolean).join("\n"));
      if (!cue) continue;
      make(text, "span", cue.source);
      if (!hide.checked && cue.translation) make(text, "span", cue.translation, "browser-translation");
      const actions = make(row, "div", "", "browser-actions");
      button(actions, favorite ? "★" : "☆", favorite ? "取消收藏" : "收藏", () => post("favorite", { index }))
        .setAttribute("aria-pressed", String(favorite));
      button(actions, "↻", looping === index ? "停止循环" : "循环播放本句", () => loop(looping === index ? -1 : index))
        .setAttribute("aria-pressed", String(looping === index));
    }
    list.scrollTop = reset ? 0 : scroll;
    highlight(false);
  }
  function poll() {
    if (path && !document.hidden && (follow.checked || looping >= 0))
      post("playback");
  }
  iina.onMessage("browser", (message) => {
    if (message.id !== id || !path) return;
    if (message.path && message.path !== path && message.path !== compare.value) return;
    if (message.error) {
      info.textContent = message.error;
      retry.hidden = message.path !== path;
      if (message.path === compare.value) compare.value = "";
    } else if (Number.isFinite(message.position)) {
      const index = activeIndex(cues, message.position);
      if (index === active) return;
      active = index;
      highlight(true);
    } else if (message.path && message.path !== path) {
      comparison = message.cues;
      filter();
    } else if (message.favorites) {
      saved = new Set(message.favorites);
      if (message.cues) {
        cues = message.cues;
        retry.hidden = true;
        hide.parentNode.hidden = !cues.some((cue) => cue.translation);
        filter();
        poll();
      } else {
        rows = entries(cues, comparison, saved, query.value, savedOnly.checked);
        page = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1));
        draw(false);
      }
    }
  });
  function render(state, selected) {
    const files = state.availableSubtitles || [];
    const file = files.find((item) => item.path === selected);
    const visible = state.media?.path && file && !state.editorOpen && !state.deletionOpen && !state.jobActive;
    const key = visible ? JSON.stringify([state.media.path, selected, state.outputDirectory, file.modifiedAt]) : "";
    root.hidden = !visible;
    const options = JSON.stringify(files.map((item) => [item.path, item.alias]));
    if (visible && (choices !== options || key !== versionKey)) {
      choices = options;
      const last = key === versionKey ? compare.value : "";
      compare.replaceChildren();
      make(compare, "option", "对比其他版本…").value = "";
      for (const item of files) {
        if (item.path === selected) continue;
        make(compare, "option", item.alias || item.path.split("/").pop()).value = item.path;
      }
      compareSection.hidden = files.length < 2;
      if (last && files.some((item) => item.path === last)) compare.value = last;
      else if (comparison) { comparison = null; filter(); }
    }
    if (key === versionKey) return;
    versionKey = key;
    if (path) post("close");
    clearInterval(timer);
    id++;
    path = visible ? selected : "";
    mediaPath = state.media?.path;
    comparison = null;
    active = looping = -1;
    follow.checked = true;
    savedOnly.checked = false;
    query.value = "";
    retry.hidden = stop.hidden = true;
    cues = [];
    filter();
    if (!visible) return;
    info.textContent = "正在读取字幕…";
    timer = setInterval(poll, 160);
    post("open", { path, mediaPath });
  }
  window.subtitleBrowser = { render };
})();
