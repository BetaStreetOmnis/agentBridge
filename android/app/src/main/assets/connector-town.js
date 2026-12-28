/* Desktop projections stay separate from SSH tasks and never persist credentials. */
window.ConnectorTown = {
  create({ $, t, element, gameSprite, uiIcon, actionButton, renderMessage, openTownChat, render, toast, state }) {
    let data = { paired: false, sessions: [], pending: [] }, choice = '', computer = '', local = false, preferred = '';
    let loading = '', failed = '', lastLoad = '';
    const messageDrafts = new Map();
    let renderedKey = '', renderedRows = [];
    const draftKey = () => data.paired && !local ? `${computer}:${choice}` : 'phone';
    const api = () => window.phoneConnector;
    const session = () => data.sessions.find(item => item.id === choice);
    const active = () => data.paired && !local;
    const pending = () => data.pending.find(item => item.sessionId === choice && item.computerId === computer);
    const canSend = () => !!session()?.canReply && data.online && !data.busy && !loading && !state.sending && !pending();
    const storageKey = () => `desktopButler:${computer}`;
    function remember(value) { try { localStorage.setItem(storageKey(), value); } catch (_) { /* memory choice remains */ } }
    function update(value) {
      const previousDraft = draftKey();
      messageDrafts.set(previousDraft, $('piInput').value);
      if (value.computer?.id !== computer) {
        computer = value.computer?.id || ''; choice = ''; preferred = ''; local = false; failed = ''; lastLoad = '';
        try { const saved = localStorage.getItem(storageKey()); local = saved === 'phone'; preferred = local ? '' : saved || ''; choice = preferred; } catch (_) { /* defaults */ }
      }
      data = value;
      if (!data.sessions.some(item => item.id === choice)) {
        choice = '';
        const replyable = data.sessions.filter(item => item.canReply);
        if (data.sessions.some(item => item.id === preferred)) choice = preferred;
        else if (replyable.length === 1) choice = replyable[0].id;
        else if (data.sessions.length === 1) choice = data.sessions[0].id;
      }
      if (previousDraft !== draftKey()) $('piInput').value = messageDrafts.get(draftKey()) || '';
      // A desktop heartbeat can update the picker without replacing the phone
      // conversation, including an in-progress edit or expanded reasoning.
      if (state.view === 'butler' && previousDraft === 'phone' && !active()) {
        source();
        return;
      }
      render();
      if (state.view === 'butler') void load();
    }
    async function load(force = false) {
      if (!active() || !data.online || data.busy || !choice || loading) return;
      const key = `${computer}:${choice}`;
      if (!force && (data.conversation?.computerId === computer && data.conversation?.sessionId === choice || lastLoad === key)) return;
      loading = key; lastLoad = key; failed = '';
      try { await api().loadTown(choice); }
      catch (error) { failed = error.message; }
      finally { loading = ''; render(); }
    }
    async function refresh() {
      failed = ''; lastLoad = '';
      try { await api().refreshTown(); await load(true); }
      catch (error) { failed = error.message; toast(error.message); }
      render();
    }
    function source() {
      const row = $('butlerSourceRow'), select = $('butlerSource');
      row.hidden = !data.paired;
      if (!data.paired) {
        if (select.options.length) select.replaceChildren();
        select.disabled = false;
        return;
      }
      // Leave options alone when only connection progress or a reply changed.
      if (!select.options.length) {
        select.append(new Option(t('选择聊天对象'), ''), new Option(t('手机管家（自选模型）'), 'phone'));
      }
      while (select.options.length > data.sessions.length + 2) select.lastElementChild.remove();
      for (const [index, item] of data.sessions.entries()) {
        const title = item.title || t('未命名任务'), agent = item.agent || 'Agent';
        const status = t(item.canReply ? '可回复' : '只读');
        const current = select.options[index + 2];
        if (current?.value === item.id && current.dataset.title === title
            && current.dataset.agent === agent && current.dataset.status === status) continue;
        const option = new Option(`${agent} · ${title} · ${status}`, item.id);
        Object.assign(option.dataset, {title, agent, status});
        if (current) current.replaceWith(option);
        else select.append(option);
      }
      select.value = local ? 'phone' : choice;
      const disabled = data.busy || !!loading || state.sending;
      if (select.disabled !== disabled) select.disabled = disabled;
    }
    function selectSource(value, fromOffice = false) {
      if (!data.paired || data.busy || loading || state.sending || state.callMode) return false;
      if (value !== 'phone' && !data.sessions.some(item => item.id === value)) return false;
      if (local ? value === 'phone' : value === choice) return true;
      messageDrafts.set(draftKey(), $('piInput').value);
      state.chatUserAway = state.chatHasNewContent = false;
      state.chatScrollLockUntil = 0;
      state.followChat = true;
      local = value === 'phone'; choice = local ? choice : value;
      $('piInput').value = messageDrafts.get(draftKey()) || '';
      preferred = local ? '' : choice; remember(local ? 'phone' : choice); failed = ''; lastLoad = '';
      // Entering from a desk will render and load once in the chat view.
      if (!fromOffice) { render(); void load(); }
      return true;
    }
    $('butlerSource').addEventListener('change', event => selectSource(event.target.value));
    function office(container) {
      if (!data.paired) return false;
      const officeId = computer;
      const article = element('article', 'office gameOffice connectorOffice');
      if (state.scene === 'map') {
        const map = element('section', 'townMap connectorTownMap'); map.setAttribute('aria-label', t('电脑地图'));
        const plots = element('div', 'mapPlots'), building = element('button', 'mapBuilding selected');
        building.type = 'button'; building.dataset.connection = data.online ? 'online' : 'record';
        const art = element('img', 'mapBuildingArt'); art.src = 'game-art/office-building.png'; art.alt = '';
        const plaque = element('span', 'mapPlaque');
        plaque.append(element('strong', '', data.computer?.name || t('已配对电脑')),
          element('small', '', `${t(data.online ? '在线' : '连接待恢复')} · ${data.sessions.length}${t(' 位员工')}`));
        building.append(art, plaque); building.addEventListener('click', () => {
          article.tabIndex = -1; article.scrollIntoView({ block: 'start', behavior: 'instant' }); article.focus({ preventScroll: true });
        });
        plots.append(building); map.append(plots, element('p', 'mapInstruction', t('点击一栋楼，查看这台电脑的员工'))); container.append(map);
      }
      article.dataset.source = 'desktop'; article.dataset.connection = data.online ? 'online' : 'record';
      const header = element('header', 'officeHeader'), title = element('div', 'officeTitle');
      title.append(element('h2', '', data.computer?.name || t('已配对电脑')),
        element('p', 'officeMeta', `${t('已配对电脑')} · ${t(data.online ? '在线' : '连接待恢复')}`),
        element('p', 'officeCheck', t('员工对应电脑授权的工具会话；可回复的员工使用电脑模型。')));
      const actions = element('div', 'officeActions');
      actions.append(actionButton(t(data.online ? '刷新员工' : '重新连接'), () => void refresh(), 'dark'));
      header.append(title, actions); article.append(header);
      const employees = element('div', 'employees');
      if (!data.sessions.length) employees.append(element('p', 'officeEmpty', t(data.busy
        ? '正在读取电脑员工…' : data.online ? '还没有发现电脑会话。请在桌面“连接手机”启用自动发现，并在工具中新建会话。' : '电脑连接恢复后会自动读取已分享的员工。')));
      for (let index = 0; index < data.sessions.length; index += 2) {
        const floor = element('div', 'gameFloor');
        data.sessions.slice(index, index + 2).forEach(item => {
          const card = element('button', 'employee'); card.type = 'button';
          card.dataset.source = 'desktop'; card.dataset.sessionId = item.id;
          card.dataset.state = !data.online ? 'record' : item.status === 'running' ? 'working' : 'idle';
          const stage = element('span', 'employeeStage'); stage.setAttribute('aria-hidden', 'true');
          stage.append(gameSprite(item.agent || 'codex', state.scene === 'workstations'));
          stage.append(element('span', 'employeeBubble', t(!data.online ? '连接待恢复' : item.status === 'running' ? '运行中' : item.canReply ? '可回复' : '只读')));
          const info = element('div', 'employeeInfo');
          info.append(element('span', 'employeeName', item.title || t('未命名任务')),
            element('span', 'employeeSub', data.online ? (item.canReply ? t('沿用电脑模型，继续当前任务') : (item.replyReason || t('点击查看电脑会话'))) : t('上次同步的会话，连接后可查看')),
            element('span', 'stateChip', `${item.agent || 'Agent'} · ${t(item.canReply ? '可回复' : '只读')}`));
          const arrow = element('span', 'employeeOpen'); arrow.append(uiIcon('arrow'));
          card.append(stage, info, arrow);
          card.addEventListener('click', () => {
            if (!card.isConnected || officeId !== computer) return;
            if (!selectSource(item.id, true)) { toast(t('请稍等，当前对话正在处理')); return; }
            openTownChat(card);
          });
          floor.append(card);
        });
        employees.append(floor);
      }
      article.append(employees); container.append(article); return true;
    }
    function butler() {
      source();
      for (const id of ['butlerAttentionDetails', 'butlerPlanDetails', 'openManaged']) $(id).classList.toggle('hidden', active());
      $('butler').dataset.source = active() ? 'desktop' : 'phone';
      if (!active()) {
        $('connectionHint').classList.remove('desktopNotice');
        renderedKey = ''; renderedRows = [];
        return false;
      }
      const selected = session(), kept = pending(), ready = !!selected && data.online && selected.canReply;
      const agent = selected ? selected.agent || 'Agent' : '';
      const label = selected?.agent ? window.ButlerWorkspace.agentLabel(agent) : '';
      $('piInput').placeholder = !label ? t('回复电脑助手…') : document.documentElement.lang.startsWith('en')
        ? 'Message ' + label + '…' : '给 ' + label + ' 发消息…';
      window.ButlerWorkspace.setPortrait(agent, gameSprite);
      $('butler').dataset.modelReady = String(ready);
      $('piSheetTitle').textContent = selected?.title || t('选择电脑助手');
      $('piMeta').textContent = data.computer?.name || t('电脑助手');
      $('butlerEmployeeName').textContent = selected?.title || t('选择电脑助手'); $('butlerEmployeeName').disabled = false;
      $('butlerEmployeeSub').textContent = selected && !selected.canReply ? (selected.replyReason || t('当前员工仅支持查看历史消息，请切换可回复的电脑助手。')) : (selected?.replyNotice || t('沿用所选会话的上下文和电脑模型。'));
      $('openCloudFromButler').querySelector('.actionLabel').textContent = t('手机模型');
      $('piMemoryScopeRow').classList.add('hidden'); $('butlerScopePreview').textContent = selected?.title || t('电脑会话');
      $('connectionHint').classList.remove('error');
      window.ButlerLayout.notice(failed || (kept ? t(kept.status === 'unknown' || kept.status === 'failed'
        ? '上一条发送尚未确认，请先查看发送状态' : '电脑助手正在回复…') : !data.online ? data.status || t('连接待恢复')
        : !selected ? t('选择一个已分享的会话作为电脑助手。') : !selected.canReply
        ? (session()?.replyReason || t('当前会话只读：该工具尚未接入回复，或会话状态不满足条件。')) : t('已使用电脑模型，可以直接发消息。')), false);
      $('checkButlerModel').textContent = t(kept ? '查看发送状态' : !selected && data.online && data.sessions.length ? '选择聊天对象' : data.online ? '刷新对话' : '重新连接');
      $('connectionHint').classList.toggle('desktopNotice', !!(failed || kept || !data.online || !selected && !data.sessions.length || selected && !selected.canReply));
      $('checkButlerModel').disabled = data.busy || !!loading || state.sending;
      const chat = $('piMessages'), key = draftKey();
      const switched = key !== renderedKey;
      const follow = switched || chat.scrollHeight - chat.scrollTop - chat.clientHeight < 40;
      if (switched) {
        renderedRows = [];
        renderedKey = key;
        state.chatUserAway = state.chatHasNewContent = false;
        state.chatScrollLockUntil = 0;
      }
      const current = data.conversation?.computerId === computer && data.conversation?.sessionId === choice ? data.conversation : null;
      const messages = (current?.messages || []).filter(item => ['user', 'assistant'].includes(item.role));
      if (kept && !messages.some(item => item.role === 'user' && item.text === kept.text)) {
        messages.push({role: 'user', text: kept.text});
      }
      // Keep unchanged DOM, selection, code scroll and expanded reasoning on heartbeats.
      let unchanged = 0;
      while (unchanged < messages.length && unchanged < renderedRows.length) {
        const old = renderedRows[unchanged], item = messages[unchanged];
        if (old.role !== item.role || old.text !== item.text || old.agent !== agent) break;
        unchanged++;
      }
      const changed = switched || unchanged !== messages.length || unchanged !== renderedRows.length;
      if (changed || !messages.length) {
        while (chat.childElementCount > unchanged) chat.lastElementChild.remove();
        renderedRows.length = unchanged;
        for (let i = unchanged; i < messages.length; i++) {
          const {role, text} = messages[i];
          chat.append(renderMessage(role, text || '', agent));
          renderedRows.push({role, text, agent});
        }
        if (!messages.length) {
          const welcome = element('div', 'chatWelcome');
          welcome.append(window.ButlerWorkspace.welcomeScene(agent ? gameSprite(agent) : null));
          welcome.append(element('h4', '', !data.online ? t('正在连接电脑助手') : selected ? label || t('电脑助手') : t('选择电脑助手')));
          if (ready) {
            welcome.append(element('p', '', selected.title || t('直接和电脑助手聊聊')));
            window.ButlerWorkspace.welcomeActions(welcome, true);
          }
          if (!selected && data.sessions.length) welcome.append(actionButton(t('选择聊天对象'), choose, 'chatSetupAction'));
          chat.append(welcome);
        }
        if (follow) chat.scrollTop = chat.scrollHeight;
        else state.chatHasNewContent = true;
      }
      $('butler').classList.toggle('hasConversation', !!messages.length);
      $('butler').dataset.emptyChat = String(!messages.length);
      $('chatComposerStatus').textContent = $('butlerConnectionText').textContent;
      $('sendPi').disabled = !canSend() || !$('piInput').value.trim();
      state.followChat = false;
      void load(); return true;
    }
    async function send() {
      if (!active()) return false;
      if (state.sending || data.busy || loading) return true;
      if (!session() || !data.online || !session().canReply) { toast(t('请先选择可回复的电脑助手')); return true; }
      if (pending()) { toast(t('上一条发送尚未确认，请先查看发送状态')); return true; }
      const text = $('piInput').value.trim(); if (!text) return true;
      state.sending = true; failed = ''; render();
      try { await api().sendTown(choice, text); if ($('piInput').value.trim() === text) $('piInput').value = ''; }
      catch (error) { failed = error.message; toast(error.message); }
      finally { state.sending = false; render(); }
      return true;
    }
    function choose() {
      $('butlerActions').open = false;
      $('butlerAssistantPicker').click();
    }
    return { update, active, canSend, office, butler, send, refresh, source, draftKey,
      count: () => data.paired ? data.sessions.length : 0,
      paired: () => data.paired,
      usePhone: () => selectSource('phone'),
      online: () => !!data.online,
      choose,
      inspect: () => pending() ? api().openSession(choice) : !choice && data.online && data.sessions.length ? choose() : void refresh()
    };
  }
};
