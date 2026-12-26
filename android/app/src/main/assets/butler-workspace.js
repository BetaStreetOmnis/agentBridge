/* Conversation presentation; source routing remains owned by ConnectorTown. */
(function (global) {
  'use strict';
  const $ = id => document.getElementById(id);
  const en = () => document.documentElement.lang.startsWith('en');
  const text = (zh, english) => en() ? english : zh;
  const agentNames = new Map([
    ['codex', 'Codex'], ['claude-code', 'Claude Code'], ['opencode', 'OpenCode'],
    ['gemini', 'Gemini'], ['dsh', 'DSH']
  ]);
  const agentLabel = name => agentNames.get(name) || name;
  function button(label, action, className) {
    const node = document.createElement('button');
    node.type = 'button'; node.className = className || 'messageAction';
    node.textContent = label; node.addEventListener('click', action); return node;
  }
  const icons = {
    copy: 'M9 8h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM4 15H3V5a2 2 0 0 1 2-2h10v2',
    done: 'm4 12 5 5L20 6',
    quote: 'M10 5 3 12l7 7v-5c5 0 8 1 11 5-1-7-4-10-11-10Z',
    edit: 'M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7 M17 3l4 4-10 10-5 1 1-5Z M15 5l4 4',
    retry: 'M20 10a8 8 0 0 0-14-3L3 10m0-6v6h6 M4 14a8 8 0 0 0 14 3l3-3m0 6v-6h-6',
    folder: 'M3 18V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v2 M3 18l2-7h17l-2 8H4Z',
    review: 'M9 4H5a2 2 0 0 0-2 2v3m12-5h4a2 2 0 0 1 2 2v3M3 15v3a2 2 0 0 0 2 2h4m6 0h4a2 2 0 0 0 2-2v-3 M8 12l3 3 5-6',
    list: 'm3 6 1.5 1.5L7.5 4M11 6h10M3 12l1.5 1.5 3-3.5M11 12h10M3 18l1.5 1.5 3-3.5M11 18h10',
    changes: 'M6 9v6m0-12a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0 12a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm12-12a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0 6q0 9-9 9',
    calendar: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18M7 15h3',
    note: 'M6 3h8l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm7 0v6h6M8 12h7m-7 4h5',
    terminal: 'M5 6l6 6-6 6m8 0h7',
    thought: 'M9 17c0-3-4-4-4-9a7 7 0 0 1 14 0c0 5-4 6-4 9H9ZM10 21h4M12 17v-6m-2-2 2 2 2-2'
  };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', icons[name]);
    svg.append(path);
    return svg;
  }
  function iconButton(name, label, action) {
    const control = button('', action);
    const caption = document.createElement('span');
    caption.className = 'visuallyHidden';
    caption.textContent = control.title = label;
    control.append(icon(name), caption);
    return control;
  }
  async function copy(value, trigger) {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
      else {
        const active = document.activeElement;
        const area = document.createElement('textarea');
        area.value = value; area.className = 'clipboardBuffer'; document.body.append(area);
        area.select(); const ok = document.execCommand('copy'); area.remove(); active?.focus({preventScroll: true});
        if (!ok) throw new Error('Clipboard unavailable');
      }
      trigger.querySelector('path').setAttribute('d', icons.done);
      trigger.querySelector('span').textContent = text('已复制', 'Copied');
      clearTimeout(trigger.restoreIcon);
      trigger.restoreIcon = setTimeout(() => {
        trigger.querySelector('path').setAttribute('d', icons.copy);
        trigger.querySelector('span').textContent = trigger.title;
      }, 1600);
    } catch (_) { feedback(text('复制失败，请长按选择', 'Copy failed. Press and hold to select.')); }
  }
  function copyButton(value, label) {
    const node = iconButton('copy', label || text('复制', 'Copy'), () => copy(value, node));
    node.setAttribute('aria-live', 'polite');
    return node;
  }
  function addToDraft(value) {
    const input = $('piInput');
    if (input.disabled || input.readOnly) return;
    const next = (input.value ? input.value + '\n\n' : '') + value;
    if (next.length > input.maxLength) {
      feedback(text('内容超过输入上限，已保留原草稿', 'That exceeds the input limit. Your draft is unchanged.'));
      return;
    }
    closeBubble();
    input.value = next;
    input.dispatchEvent(new Event('input', {bubbles: true}));
    input.focus({preventScroll: true});
    input.setSelectionRange(next.length, next.length);
    input.scrollTop = input.scrollHeight;
  }
  function decorate(row, content) {
    const actions = document.createElement('div'); actions.className = 'messageActions';
    if (content) {
      actions.append(copyButton(content));
      actions.append(iconButton('quote', text('引用', 'Quote'), () => {
        addToDraft(content.split('\n').map(line => '> ' + line).join('\n') + '\n\n');
      }));
    }
    row.append(actions);
    const bubble = row.querySelector('.messageUserText');
    if (bubble) {
      bubble.setAttribute('aria-expanded', 'false');
      bubble.addEventListener('click', () => {
        if (window.getSelection()?.type === 'Range') return;
        const expand = bubble.getAttribute('aria-expanded') !== 'true';
        closeBubble();
        if (expand) bubble.setAttribute('aria-expanded', 'true');
      });
    }
  }
  function closeBubble() {
    const bubble = document.querySelector('.messageUserText[aria-expanded=true]');
    if (!bubble) return false;
    bubble.setAttribute('aria-expanded', 'false');
    return true;
  }
  // Keep the visible answer, copy, quote and task links in sync. Only a
  // leading reasoning block has special meaning, including during a stream.
  function splitReply(content) {
    let answer = String(content || '');
    const thoughts = [];
    let match;
    while ((match = /^\s*<think>/.exec(answer))) {
      const end = answer.indexOf('</think>', match[0].length);
      thoughts.push(answer.slice(match[0].length, end < 0 ? undefined : end));
      answer = end < 0 ? '' : answer.slice(end + '</think>'.length).replace(/^\s*\n/, '');
    }
    return {answer, thought: thoughts.length ? thoughts.join('\n\n') : null};
  }
  function reasoning({answer, thought}, render) {
    if (thought === null) return render(answer);
    const wrapper = document.createElement('div'); wrapper.className = 'messageBody';
    const details = document.createElement('details'); details.className = 'messageReasoning';
    const summary = document.createElement('summary');
    summary.append(icon('thought'), text('思考过程', 'Reasoning'));
    details.append(summary, render(thought)); wrapper.append(details);
    if (answer.trim()) wrapper.append(render(answer));
    return wrapper;
  }
  // Streaming Markdown can revise its last block when a fence, list or table
  // closes. Keep the finished prefix in place, including any text selection.
  function updateRich(current, next) {
    let index = 0;
    while (index < current.childElementCount && index < next.childElementCount
        && current.children[index].isEqualNode(next.children[index])) index++;
    while (current.childElementCount > index) current.lastElementChild.remove();
    while (next.children[index]) current.append(next.children[index]);
  }
  function updateStream(row, content, render) {
    const body = row.querySelector('.messageBody, .butlerRich');
    const next = reasoning(splitReply(content), render);
    if (body.className !== next.className) {
      body.replaceWith(next);
    } else if (body.classList.contains('messageBody')) {
      // Keep the actual details element so the reader can expand it mid-reply.
      updateRich(body.querySelector('details .butlerRich'), next.querySelector('details .butlerRich'));
      const answer = body.querySelector(':scope > .butlerRich');
      const incoming = next.querySelector(':scope > .butlerRich');
      if (answer && incoming) updateRich(answer, incoming);
      else if (incoming) body.append(incoming);
      else answer?.remove();
    } else updateRich(body, next);
  }
  function revision(row, user, reply, submit) {
    const actions = row.querySelector('.messageActions');
    actions.append(iconButton('retry', text('重新生成', 'Regenerate'), () => submit(user.content)));
    actions.append(iconButton('edit', text('编辑问题', 'Edit question'), () => {
      if (row.querySelector('.messageEditArea')) return;
      const form = document.createElement('div'); form.className = 'messageEditArea';
      const input = document.createElement('textarea'); input.value = user.content; input.maxLength = 4000;
      input.setAttribute('aria-label', text('编辑当前最后一轮问题', 'Edit the latest question'));
      const hint = document.createElement('p'); hint.className = 'messageRevisionInfo';
      hint.textContent = text('仅替换当前最后一轮。新回复成功后才保存，失败保留原回复。', 'Only the latest turn is replaced, after a successful reply. Failures keep the original.');
      const save = button(text('保存并重新生成', 'Save and regenerate'), () => { if (input.value.trim()) submit(input.value.trim()); });
      form.append(hint, input, save, button(text('取消', 'Cancel'), () => form.remove())); row.append(form); input.focus(); form.lastElementChild.scrollIntoView({block: 'nearest'});
    }));
    if (reply.revisions?.length) {
      const details = document.createElement('details'); details.className = 'messageRevisionInfo';
      const summary = document.createElement('summary'); summary.textContent = text('查看此前版本', 'Previous versions'); details.append(summary);
      for (const version of reply.revisions) {
        const entry = document.createElement('p'); entry.textContent = text('我：', 'Me: ') + version.user.content + '\n' + text('管家：', 'Assistant: ') + version.assistant.content; details.append(entry);
      }
      row.append(details);
    }
  }
  // Suggestions only add text to the current draft. Sending is always explicit.
  function prompts(desktop) {
    const choices = desktop ? [
      ['folder', text('了解项目', 'Explore'), text('结构与入口', 'Project layout'), text('请介绍这个项目的目录结构、启动入口和运行方式。', 'Explain this project’s layout, entry point and how to run it.')],
      ['review', text('检查问题', 'Find issues'), text('定位潜在风险', 'Potential risks'), text('请检查当前改动中可能出现的问题，按风险排序，先不要修改代码。', 'Review the current changes for potential issues. Rank them by risk without editing code.')],
      ['list', text('梳理测试', 'Check tests'), text('覆盖与缺口', 'Coverage gaps'), text('请梳理现有测试覆盖了哪些场景，指出还需要补充的用例。', 'Summarize test coverage and identify missing cases.')],
      ['changes', text('最近改动', 'Changes'), text('提交与本地修改', 'Commits and edits'), text('请总结最近的提交和本地修改，说明对现有功能的影响。', 'Summarize recent commits and local edits, including their impact.')]
    ] : [
      ['list', text('今日优先级', 'Priorities'), text('先做哪件事', 'What comes first'), text('今天最应该先处理哪件事？', 'What should I work on first today?')],
      ['review', text('等我确认', 'Decisions'), text('需要我回复的事', 'Waiting for me'), text('哪些任务在等我确认？列出每件事需要我回复的内容。', 'Which tasks need my input? List the decisions I need to make.')],
      ['note', text('总结进展', 'Progress'), text('进度与风险', 'Updates and risks'), text('请总结今日进展和风险。', 'Summarize today’s progress and risks.')],
      ['calendar', text('明日安排', 'Tomorrow'), text('列出下一步', 'Plan next steps'), text('帮我安排明天的优先级。', 'Help me prioritize tomorrow’s work.')]
    ];
    return choices.map(([name, title, description, prompt]) => {
      const action = button('', () => {
        if ($('chatPromptDialog').open) $('chatPromptDialog').close();
        addToDraft(prompt);
      }, 'chatWelcomeAction');
      const heading = document.createElement('strong');
      const detail = document.createElement('span');
      heading.textContent = title; detail.textContent = description;
      action.append(icon(name), heading, detail);
      return action;
    });
  }
  function welcomeActions(welcome, desktop) {
    const actions = document.createElement('div');
    actions.className = 'chatWelcomeActions';
    actions.append(...prompts(desktop));
    welcome.append(actions);
  }
  function setupComposer() {
    const dialog = $('chatPromptDialog');
    $('chatPromptButton').addEventListener('click', () => {
      $('chatPromptList').replaceChildren(...prompts($('butler').dataset.source === 'desktop'));
      dialog.showModal();
    });
    $('chatPromptClose').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => {
      if (event.target === dialog && event.clientY < dialog.getBoundingClientRect().top) dialog.close();
    });
    const preference = $('chatNearInput');
    const applyPosition = () => $('piMessages').classList.toggle('nearInput', preference.checked);
    try { preference.checked = localStorage.getItem('chatNearInput') === 'true'; } catch (_) {}
    applyPosition();
    preference.addEventListener('change', () => {
      applyPosition();
      try { localStorage.setItem('chatNearInput', String(preference.checked)); } catch (_) {}
    });
    document.addEventListener('pointerdown', event => {
      if (!event.target.closest('.piMessage.user')) closeBubble();
    }, {passive: true});
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) closeBubble();
    });
  }
  function setPortrait(agent, gameSprite) {
    const portrait = $('piAvatar');
    if (portrait.dataset.agent === agent) return;
    portrait.dataset.agent = agent;
    portrait.replaceChildren(agent ? gameSprite(agent) : icon('terminal'));
  }
  function welcomeScene(sprite) {
    const scene = document.createElement('div');
    scene.className = 'chatWelcomeScene';
    scene.setAttribute('aria-hidden', 'true');
    if (sprite) scene.append(sprite);
    return scene;
  }
  let feedback;
  function mount(notify, gameSprite) {
    feedback = notify;
    setupComposer();
    const select = $('butlerSource'), sheet = $('butlerAssistantDialog'), search = $('butlerAssistantSearch');
    const trigger = $('butlerAssistantPicker');
    if (en()) {
      $('butlerAssistantTitle').textContent = 'Choose assistant';
      $('butlerAssistantClose').textContent = 'Close';
      $('butlerAssistantClose').setAttribute('aria-label', 'Close');
      $('butlerAssistantSearch').placeholder = 'Search tools or conversations';
      $('butlerAssistantSearch').setAttribute('aria-label', 'Search assistants');
      $('butlerAssistantConfigure').textContent = 'Configure phone model';
      sheet.querySelector('p').textContent = 'Desktop sessions keep their own context. Drafts stay with each chat.';
    }
    const refresh = () => {
      const option = select.selectedOptions[0];
      const paired = !select.closest('[hidden]');
      const desktop = paired && option?.value !== 'phone';
      const agent = option?.dataset.agent;
      trigger.textContent = desktop && agent ? [agentLabel(agent), $('piMeta').textContent].join(' · ')
        : $('piMeta').textContent || text('手机管家', 'Phone assistant');
      trigger.title = [option?.dataset.title, trigger.textContent].filter(Boolean).join(' · ');
      trigger.setAttribute('aria-label', text('切换助手', 'Switch assistant') + ' · ' + trigger.title);
      trigger.disabled = select.disabled || document.body.classList.contains('callMode');
    };
    function present(choice, title, detail, selected, agent = 'pi') {
      const heading = document.createElement('strong');
      const subtitle = document.createElement('span');
      heading.textContent = title;
      subtitle.textContent = detail;
      choice.replaceChildren(gameSprite(agent), heading, subtitle);
      choice.setAttribute('aria-pressed', String(selected));
      choice.disabled = select.disabled;
      $('butlerAssistantList').append(choice);
    }
    const list = () => {
      const target = $('butlerAssistantList'); target.replaceChildren();
      const options = select.closest('[hidden]') ? [] : Array.from(select.options).filter(item => item.value);
      if (!options.some(item => item.value === 'phone')) options.unshift({ value: 'phone', textContent: text('手机管家 · 自定义模型', 'Phone assistant · Custom model') });
      const profiles = global.ModelLibrary?.profiles() || [];
      const current = select.closest('[hidden]') ? 'phone' : select.value;
      const query = search.value.trim().toLowerCase();
      const matches = (...parts) => parts.join(' ').toLowerCase().includes(query);
      options.sort((a,b) => Number(a.value === 'phone') - Number(b.value === 'phone'));
      for (const option of options) {
        if (profiles.length && option.value === 'phone') continue;
        const info = option.dataset;
        const title = info?.title || text('手机管家', 'Phone assistant');
        const detail = info?.agent ? agentLabel(info.agent) + ' · ' + info.status
          : text('使用手机上的模型配置', 'Use the model configured on this phone');
        if (!matches(title, detail, option.textContent)) continue;
        const choice = button('', () => {
          if (select.disabled) return;
          if (!select.closest('[hidden]')) { select.value = option.value; select.dispatchEvent(new Event('change', { bubbles: true })); }
          sheet.close(); refresh();
        }, 'assistantChoice');
        present(choice, title, detail, option.value === current, info?.agent);
      }
      for (const profile of profiles) {
        const detail = text('手机模型', 'Phone model') + (profile.favorite ? text(' · 收藏', ' · Favorite') : '');
        if (!matches(profile.name, profile.modelId, detail)) continue;
        const choice = button('', async () => {
          choice.disabled = true;
          if (await global.ModelLibrary.choose(profile.profileId, false)) {
            if (!select.closest('[hidden]')) { select.value = 'phone'; select.dispatchEvent(new Event('change', {bubbles:true})); }
            sheet.close(); refresh();
          } else choice.disabled = select.disabled;
        }, 'assistantChoice');
        present(choice, profile.name || profile.modelId, detail,
          current === 'phone' && profile.profileId === global.ModelLibrary.activeId());
      }
      if (!target.childElementCount) target.textContent = text('没有匹配的助手', 'No matching assistants');
    };
    trigger.addEventListener('click', () => {
      if (sheet.open) return;
      search.value = '';
      list();
      sheet.showModal();
      $('butlerAssistantList').scrollTop = 0;
    });
    sheet.addEventListener('click', event => {
      if (event.target !== sheet) return;
      const box = sheet.getBoundingClientRect();
      if (event.clientY < box.top || event.clientX < box.left || event.clientX > box.right) sheet.close();
    });
    $('butlerAssistantClose').addEventListener('click', () => sheet.close());
    $('butlerAssistantConfigure').addEventListener('click', () => { sheet.close(); $('openCloudFromButler').click(); });
    search.addEventListener('input', list);
    new MutationObserver(() => {
      refresh();
      if (sheet.open) list();
    }).observe(select, { childList: true, subtree: true, attributes: true });
    new MutationObserver(refresh).observe($('piMeta'), { childList: true, subtree: true, characterData: true });
    refresh();
  }
  global.ButlerWorkspace = { decorate, splitReply, reasoning, updateStream, copyButton, revision, mount, agentLabel, setPortrait, welcomeScene, welcomeActions, closeBubble, icon };
})(window);
