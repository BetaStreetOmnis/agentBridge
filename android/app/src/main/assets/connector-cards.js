(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const DEFAULT_VISIBLE_CHANGES = 3;
  let lastLoadKey = '';
  let loadingCards = false;
  let expandedChanges = false;
  let cachedFiles = [];
  let cachedWorkspace = '';
  let cachedApprovals = [];
  let copiedPath = '';
  let copiedTimer = 0;

  async function pollBridgeResult(id) {
    for (let i = 0; i < 120; i++) {
      const job = JSON.parse(window.ConnectorBridge.result(id));
      if (job.state === 'done') {
        if (!job.result?.ok) {
          throw new Error(job.result?.error || '操作失败');
        }
        return job.result.data;
      }
      if (job.state === 'missing') {
        throw new Error('操作状态已丢失');
      }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    throw new Error('等待连接器响应超时');
  }

  async function bridgeCall(action, args) {
    if (!window.ConnectorBridge?.begin) {
      throw new Error('连接器桥接不可用');
    }
    const job = JSON.parse(window.ConnectorBridge.begin(action, JSON.stringify(args || {})));
    if (!job.ok) {
      throw new Error(job.error || '无法发起操作');
    }
    return pollBridgeResult(job.id);
  }

  function ensureCardsSlot() {
    const conv = $('connectorConversation');
    const messages = $('connectorMessages');
    if (!conv || !messages) return null;
    let slot = $('connectorCardsSlot');
    if (!slot) {
      slot = document.createElement('div');
      slot.id = 'connectorCardsSlot';
      slot.className = 'connectorCardsSlot';
      conv.insertBefore(slot, messages);
    }
    return slot;
  }

  function copyPath(path) {
    const markCopied = () => {
      copiedPath = path;
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => {
        copiedPath = '';
        renderCards();
      }, 1600);
      renderCards();
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(path).then(markCopied).catch(() => {
        fallbackCopy(path);
        markCopied();
      });
    } else {
      fallbackCopy(path);
      markCopied();
    }
  }

  function fallbackCopy(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand('copy');
    } catch (_) {}
    area.remove();
  }

  async function decideApproval(approvalId, decision, btnGroup) {
    const snap = window.phoneConnector?.snapshot?.();
    const computerId = snap?.computer?.id;
    if (!computerId) return;
    btnGroup.forEach(btn => { btn.disabled = true; });
    try {
      await bridgeCall('decideApproval', { computerId, approvalId, decision });
      cachedApprovals = cachedApprovals.filter(item => item.id !== approvalId);
      renderCards();
    } catch (err) {
      btnGroup.forEach(btn => { btn.disabled = false; });
      window.phoneUI?.notice?.(err.message || '审批提交失败');
    }
  }

  function renderApprovalCard(item) {
    const card = document.createElement('article');
    card.className = 'approvalCard';

    const header = document.createElement('div');
    header.className = 'approvalCardHeader';

    const badge = document.createElement('span');
    badge.className = 'approvalBadge';
    badge.textContent = '⚠ 需要审批';

    const meta = document.createElement('span');
    meta.className = 'approvalToolMeta';
    meta.textContent = [item.backend, item.toolName].filter(Boolean).join(' · ') || 'tool';
    header.append(badge, meta);
    card.appendChild(header);

    if (item.description || item.reason) {
      const desc = document.createElement('p');
      desc.className = 'approvalDesc';
      desc.textContent = item.description || item.reason;
      card.appendChild(desc);
    }

    if (item.command) {
      const cmd = document.createElement('pre');
      cmd.className = 'approvalCommandWell';
      cmd.textContent = '$ ' + item.command;
      card.appendChild(cmd);
    }

    const actions = document.createElement('div');
    actions.className = 'approvalActions';

    const rejectBtn = document.createElement('button');
    rejectBtn.type = 'button';
    rejectBtn.className = 'approvalBtn reject';
    rejectBtn.textContent = '拒绝';

    const allowBtn = document.createElement('button');
    allowBtn.type = 'button';
    allowBtn.className = 'approvalBtn allow';
    allowBtn.textContent = '允许本次';

    const buttons = [rejectBtn, allowBtn];
    rejectBtn.onclick = () => void decideApproval(item.id, 'reject', buttons);
    allowBtn.onclick = () => void decideApproval(item.id, 'allow_once', buttons);

    actions.append(rejectBtn, allowBtn);
    card.appendChild(actions);
    return card;
  }

  function renderChangeCard(files) {
    if (!files || files.length === 0) return null;
    const card = document.createElement('section');
    card.className = 'changeCard';

    let totalAdd = 0;
    let totalDel = 0;
    for (const f of files) {
      totalAdd += Number(f.added || 0);
      totalDel += Number(f.removed || 0);
    }

    const header = document.createElement('div');
    header.className = 'changeCardHeader';

    const title = document.createElement('span');
    title.className = 'changeCardTitle';
    title.textContent = `代码变更 · ${files.length} 个文件`;

    const totals = document.createElement('span');
    totals.className = 'changeTotals';
    const addEl = document.createElement('span');
    addEl.className = 'diffAdd';
    addEl.textContent = '+' + totalAdd;
    const delEl = document.createElement('span');
    delEl.className = 'diffDel';
    delEl.textContent = '-' + totalDel;
    totals.append(addEl, delEl);
    header.append(title, totals);
    card.appendChild(header);

    const rows = document.createElement('div');
    rows.className = 'changeRows';
    const limit = expandedChanges ? files.length : Math.min(DEFAULT_VISIBLE_CHANGES, files.length);

    for (let i = 0; i < limit; i++) {
      const f = files[i];
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'changeRow';
      row.title = '点击复制路径';
      row.onclick = () => copyPath(f.path || f.fileName || '');

      const info = document.createElement('span');
      info.className = 'changeFileInfo';
      const name = document.createElement('span');
      name.className = 'changeFileName';
      name.textContent = f.fileName || f.path || '';
      info.appendChild(name);
      if (f.directory) {
        const dir = document.createElement('span');
        dir.className = 'changeFileDir';
        dir.textContent = f.directory;
        info.appendChild(dir);
      }

      const stats = document.createElement('span');
      stats.className = 'changeRowStats';
      if (copiedPath && copiedPath === (f.path || f.fileName)) {
        const tag = document.createElement('span');
        tag.className = 'changeCopiedTag';
        tag.textContent = '已复制';
        stats.appendChild(tag);
      } else {
        const rAdd = document.createElement('span');
        rAdd.className = 'diffAdd';
        rAdd.textContent = '+' + Number(f.added || 0);
        const rDel = document.createElement('span');
        rDel.className = 'diffDel';
        rDel.textContent = '-' + Number(f.removed || 0);
        stats.append(rAdd, rDel);
      }

      row.append(info, stats);
      rows.appendChild(row);
    }
    card.appendChild(rows);

    if (files.length > DEFAULT_VISIBLE_CHANGES) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'changeExpandBtn';
      toggle.textContent = expandedChanges
        ? '收起文件列表'
        : `展开全部 ${files.length} 个文件`;
      toggle.onclick = () => {
        expandedChanges = !expandedChanges;
        renderCards();
      };
      card.appendChild(toggle);
    }
    return card;
  }

  function renderCards() {
    const slot = ensureCardsSlot();
    if (!slot) return;
    slot.replaceChildren();
    for (const item of cachedApprovals) {
      slot.appendChild(renderApprovalCard(item));
    }
    const changeCard = renderChangeCard(cachedFiles);
    if (changeCard) {
      slot.appendChild(changeCard);
    }
  }

  async function syncSessionCards(force) {
    const conv = $('connectorConversation');
    if (!conv || conv.hidden) {
      cachedFiles = [];
      cachedApprovals = [];
      lastLoadKey = '';
      renderCards();
      return;
    }
    const snap = window.phoneConnector?.snapshot?.();
    const computerId = snap?.computer?.id;
    const sessionId = snap?.conversation?.sessionId;
    if (!snap?.online || !computerId || !sessionId) return;

    const loadKey = `${computerId}:${sessionId}`;
    if (!force && (loadingCards || loadKey === lastLoadKey)) return;
    loadingCards = true;
    if (loadKey !== lastLoadKey) {
      expandedChanges = false;
      lastLoadKey = loadKey;
    }
    try {
      const [changesResp, approvalsResp] = await Promise.all([
        bridgeCall('changes', { computerId, sessionId }).catch(() => ({ files: [] })),
        bridgeCall('approvals', { computerId }).catch(() => ({ approvals: [] }))
      ]);
      cachedWorkspace = changesResp?.workspace || '';
      cachedFiles = Array.isArray(changesResp?.files) ? changesResp.files : [];
      cachedApprovals = Array.isArray(approvalsResp?.approvals) ? approvalsResp.approvals : [];
      renderCards();
    } finally {
      loadingCards = false;
    }
  }

  function setupRemoteDesktopLauncher() {
    const actionsRow = document.querySelector('#connectorBackdrop .connectorMainActions');
    const stateSection = document.querySelector('#connectorBackdrop .connectorState');
    if (!actionsRow || !stateSection || $('connectorRemoteDesktop')) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'connectorRemoteDesktop';
    btn.className = 'smallAction';
    btn.textContent = '看电脑屏幕';
    actionsRow.appendChild(btn);

    const panel = document.createElement('div');
    panel.id = 'remoteDesktopPanel';
    panel.className = 'remoteDesktopPanel';
    panel.hidden = true;

    const hint = document.createElement('p');
    hint.className = 'remoteDesktopHint';
    hint.textContent = '通过已安装的外部远程桌面 App 查看电脑画面（RustDesk / Moonlight / UU 远程 / VNC）。';

    const inputRow = document.createElement('div');
    inputRow.className = 'remoteDesktopInputRow';
    const targetInput = document.createElement('input');
    targetInput.id = 'remoteDesktopTarget';
    targetInput.type = 'text';
    targetInput.autocomplete = 'off';
    targetInput.spellcheck = false;
    targetInput.placeholder = 'RustDesk ID 或电脑局域网地址（可选）';
    inputRow.appendChild(targetInput);

    const appsWrap = document.createElement('div');
    appsWrap.className = 'remoteDesktopApps';

    const statusLine = document.createElement('p');
    statusLine.className = 'remoteDesktopStatus';

    panel.append(hint, inputRow, appsWrap, statusLine);
    stateSection.appendChild(panel);

    function renderApps() {
      appsWrap.replaceChildren();
      const installed = new Set();
      try {
        if (window.ConnectorBridge?.remoteDesktopApps) {
          const parsed = JSON.parse(window.ConnectorBridge.remoteDesktopApps());
          if (Array.isArray(parsed.apps)) {
            for (const item of parsed.apps) {
              if (typeof item === 'string') installed.add(item);
              else if (item?.id && item.installed) installed.add(item.id);
            }
          }
        }
      } catch (_) {}

      const entries = [
        { id: 'rustdesk', label: 'RustDesk', installed: installed.has('rustdesk') },
        { id: 'moonlight', label: 'Moonlight', installed: installed.has('moonlight') },
        { id: 'uu', label: 'UU 远程', installed: installed.has('uu') },
        { id: 'vnc', label: 'VNC 客户端', installed: false }
      ];

      for (const app of entries) {
        const appBtn = document.createElement('button');
        appBtn.type = 'button';
        appBtn.className = app.installed ? 'smallAction dark' : 'smallAction';
        appBtn.textContent = app.installed ? `打开 ${app.label}` : app.label;
        appBtn.onclick = () => {
          const raw = targetInput.value.trim();
          const payload = { app: app.id };
          if (app.id === 'rustdesk' && raw) {
            payload.remoteId = raw;
          } else if (raw) {
            payload.host = raw;
          }
          try {
            const resp = JSON.parse(window.ConnectorBridge.openRemoteDesktop(JSON.stringify(payload)));
            if (resp.ok) {
              statusLine.textContent = resp.copiedHost
                ? `已拉起 ${app.label}（已复制目标地址到剪贴板）`
                : `已拉起 ${app.label}`;
            } else {
              statusLine.textContent = resp.error || `未检测到 ${app.label}`;
            }
          } catch (err) {
            statusLine.textContent = err.message || '拉起远程桌面失败';
          }
        };
        appsWrap.appendChild(appBtn);
      }
    }

    btn.onclick = () => {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) {
        statusLine.textContent = '';
        renderApps();
      }
    };
  }

  function init() {
    setupRemoteDesktopLauncher();
    const conv = $('connectorConversation');
    const title = $('connectorSessionTitle');
    if (conv && title) {
      const observer = new MutationObserver(() => {
        void syncSessionCards(false);
      });
      observer.observe(conv, { attributes: true, attributeFilter: ['hidden'] });
      observer.observe(title, { childList: true, characterData: true, subtree: true });
    }
    const refreshBtn = $('connectorRefresh');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => {
        setTimeout(() => void syncSessionCards(true), 600);
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
