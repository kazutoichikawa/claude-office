import './style.css';
import { computeWorld } from './game/world/officeLayout';
import { isNotFound, loadData } from './services/dataSource';
import { Director } from './services/Director';
import { Area } from './ui/components/Area';
import { DepartmentCardList } from './ui/components/DepartmentCardList';
import { OfficeDialogs } from './ui/OfficeDialogs';
import { ProductDialogs } from './ui/ProductDialogs';
import type { Department, LedgerKind, Product, Session } from './domain/types';
import { toClaudeDesktopUrl } from './domain/rules';
import { agentStateOf, claudeCodeOpenUrl, desktopOpenUrl, newSessionOpenUrl, sessionKindOf } from './domain/sessionState';
import { bus } from './core/EventBus';

async function main(): Promise<void> {
  const { departments: loadedDepartments, sessions: loadedSessions, scenarios, products: loadedProducts, source, fallback } = await loadData();
  let departments: Department[] = [...loadedDepartments];
  let sessions: Session[] = [...loadedSessions];
  let products: Product[] = [...loadedProducts];
  const scenarioById = new Map(scenarios.map((s) => [s.id, s]));

  let world = computeWorld(departments);

  const office = document.getElementById('office')!;
  const area = await Area.mount(office, world);
  const { scene, overlay } = area;
  if (fallback) overlay.toast('DBに接続できないため、モックデータで表示しています');

  const activeCount = document.getElementById('activeCount')!;
  const setActiveCount = (n: number) => {
    activeCount.textContent = `${n}人のClaudeが稼働中`;
  };

  // 部署名の変更 → DB に保存して、カード・看板・トーストに反映
  const cards = new DepartmentCardList(
    world.zones,
    {
      onRename: async (zoneId, name) => {
        try {
          const updated = await source.renameDepartment(zoneId, name);
          const zone = scene.zone(zoneId);
          if (zone) zone.dept.name = updated.name;
          overlay.setZoneName(zoneId, updated.name);
          overlay.toast(fallback ? 'DB未接続のため、この変更は保存されません' : `部署名を「${updated.name}」に変更しました`);
          return { ok: true, name: updated.name };
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : '保存に失敗しました' };
        }
      },
      // 部署名 → 部署の詳細、× → 削除、＋ → セッションを追加、Claude → Claude メニュー
      onDetail: (zoneId, opener) => dialogs.openDepartmentDetail(zoneId, opener),
      onDelete: (zoneId, opener) => dialogs.openDeleteDepartment(zoneId, opener),
      onAddSession: (zoneId, opener) => dialogs.openAddSession(zoneId, opener),
      // ⠿ で並び替え → 区画を置き直して、フロアとカードを組み直す
      onReorder: async (ids) => {
        try {
          relayout(await source.reorderDepartments(ids));
          overlay.toast('部署を並び替えました');
          return true;
        } catch (e) {
          overlay.toast(e instanceof Error ? e.message : '並び替えられませんでした');
          return false;
        }
      },
      onAgent: (agentId, opener) => dialogs.openAgentMenu(agentId, opener),
      // プロダクト → 詳細、＋ → 作成
      onProduct: (productId, opener) => productDialogs.openDetail(productId, opener),
      onAddProduct: (zoneId, opener) => productDialogs.openCreate(zoneId, opener),
    },
    (opener) => dialogs.openCreateDepartment(opener),
  );
  cards.setProducts(products);
  office.append(cards.el);

  // ---------- プロダクト（作成・編集・削除と、費用・売上実績の行） ----------

  /** プロダクトを差し替えて（無ければ末尾に足して）部署カードを描き直す */
  const putProduct = (p: Product) => {
    const i = products.findIndex((x) => x.id === p.id);
    products = i < 0 ? [...products, p] : products.map((x) => (x.id === p.id ? p : x));
    cards.setProducts(products);
  };
  /** 費用・売上実績の行を差し替える */
  const patchRows = (kind: LedgerKind, productId: string, fn: (rows: Product['costs']) => Product['costs']) => {
    const p = products.find((x) => x.id === productId);
    if (p) putProduct({ ...p, [kind]: fn(p[kind]) });
  };
  const failure = (e: unknown, fallbackMsg: string) => ({ ok: false as const, error: e instanceof Error ? e.message : fallbackMsg });
  /** 別の画面などで先に消されていたプロダクトを、画面のデータからも外す */
  const dropProduct = (productId: string) => {
    products = products.filter((p) => p.id !== productId);
    cards.setProducts(products);
  };

  const productDialogs = new ProductDialogs({
    zone: (zoneId) => scene.zone(zoneId),
    product: (productId) => products.find((p) => p.id === productId),
    create: async (zoneId, input) => {
      try {
        const p = await source.createProduct(zoneId, input);
        putProduct(p);
        overlay.toast(`プロダクト「${p.name}」を追加しました`);
        return { ok: true, id: p.id };
      } catch (e) {
        return failure(e, 'プロダクトを追加できませんでした');
      }
    },
    update: async (productId, input) => {
      try {
        const p = await source.updateProduct(productId, input);
        putProduct(p);
        overlay.toast(`プロダクト「${p.name}」を保存しました`);
        return { ok: true };
      } catch (e) {
        if (isNotFound(e)) dropProduct(productId);
        return failure(e, 'プロダクトを保存できませんでした');
      }
    },
    remove: async (productId) => {
      const name = products.find((p) => p.id === productId)?.name ?? '';
      try {
        await source.deleteProduct(productId);
        dropProduct(productId);
        overlay.toast(`プロダクト「${name}」を削除しました`);
        return { ok: true };
      } catch (e) {
        return failure(e, 'プロダクトを削除できませんでした');
      }
    },
    addRow: async (kind, productId, row) => {
      try {
        const r = await source.addLedgerRow(kind, productId, row);
        patchRows(kind, productId, (rows) => [...rows, r]);
        return { ok: true };
      } catch (e) {
        if (isNotFound(e)) dropProduct(productId); // 行の追加の 404 はプロダクトが無いとき
        return failure(e, '保存できませんでした');
      }
    },
    updateRow: async (kind, productId, rowId, row) => {
      try {
        const r = await source.updateLedgerRow(kind, productId, rowId, row);
        patchRows(kind, productId, (rows) => rows.map((x) => (x.id === rowId ? r : x)));
        return { ok: true };
      } catch (e) {
        if (isNotFound(e)) patchRows(kind, productId, (rows) => rows.filter((x) => x.id !== rowId));
        return failure(e, '保存できませんでした');
      }
    },
    removeRow: async (kind, productId, rowId) => {
      try {
        await source.deleteLedgerRow(kind, productId, rowId);
        patchRows(kind, productId, (rows) => rows.filter((x) => x.id !== rowId));
        return { ok: true };
      } catch (e) {
        return failure(e, '削除できませんでした');
      }
    },
  });

  const sessionOf = (sessionId?: string) => sessions.find((s) => s.id === sessionId);

  // 席の増減・セッションの紐づけを、部署カード（人数・Claude の一覧）とヘッダーに反映
  const refreshZone = (zoneId: string) => {
    const agents = scene.agentsIn(zoneId).sort((a, b) => a.seat - b.seat);
    cards.setCount(zoneId, agents.length);
    cards.setAgents(zoneId, agents.map((a) => ({ id: a.id, name: a.name, state: agentStateOf(sessionOf(a.sessionId)) })));
    setActiveCount(scene.agents.size);
  };
  /**
   * 部署の追加・削除のあと、ページを読み込み直さずにオフィスを組み直す。
   * キャンバス（部屋・Claude の位置）、看板、部署カード、プロダクト一覧を新しい部署の並びで描き直す。
   */
  const relayout = (next: Department[]) => {
    // サーバーと同じ並び（左の列から、上の段から）
    departments = [...next].sort((a, b) => a.col - b.col || a.row - b.row);
    world = computeWorld(departments);
    area.setWorld(world); // 無くなった部署の Claude はここで退席する
    cards.render(world.zones);
    world.zones.forEach((z) => refreshZone(z.dept.id));
  };

  bus.on('agent:added', ({ zoneId }) => refreshZone(zoneId));
  bus.on('agent:removed', ({ zoneId }) => refreshZone(zoneId));
  world.zones.forEach((z) => refreshZone(z.dept.id));

  // セッション → 部署の席に座る Claude（名前と体の色はセッションに保存したもの）
  const seat = (s: Session) =>
    scene.addAgent({
      id: `claude:${s.id}`,
      name: s.title,
      color: s.color,
      zoneId: s.departmentId,
      sessionId: s.id,
    });
  sessions.forEach(seat);

  // 吹き出しを押す → 紐づいたセッションを Claude Desktop で開く
  //   Claude Code 連携済み（💻 など）→ その Code セッション / チャット・Cowork（💬）→ そのセッション / 未紐づけ（❗）→ Claude のメニュー
  overlay.onBubbleClick((agentId, el) => {
    const a = scene.agents.get(agentId);
    const session = sessionOf(a?.sessionId);
    if (!a || !session) return;
    if (session.claudeCodeConnected) {
      const url = claudeCodeOpenUrl(session);
      if (url) {
        overlay.toast(`「${a.name}」の Claude Code セッションを開きます`);
        window.location.href = url;
        return;
      }
    }
    if (session.url) {
      overlay.toast(`「${a.name}」のセッションを開きます`);
      window.location.href = desktopOpenUrl(session.url);
      return;
    }
    dialogs.openAgentMenu(agentId, el);
  });

  // Claude をクリック → Claude のメニュー（作業を確認する）
  bus.on('agent:click', ({ agentId }) => dialogs.openAgentMenu(agentId));

  const director = new Director(scene, scenarioById, {
    emote: (a, e, variant) => overlay.emote(a, e, variant),
    prompt: (a, k) => overlay.prompt(a, k),
    request: (zoneId, t) => cards.setRequest(zoneId, t),
  });

  // 部署カードと Claude のメニューのダイアログ
  const dialogs = new OfficeDialogs({
    zone: (zoneId) => scene.zone(zoneId),
    agent: (agentId) => {
      const a = scene.agents.get(agentId);
      return a && { id: a.id, name: a.name, zoneId: a.zoneId, session: sessionOf(a.sessionId) };
    },
    sessions: (zoneId) => sessions.filter((s) => s.departmentId === zoneId),
    openUrl: (url) => {
      window.location.href = url; // claude:// → Claude Desktop が開く
    },
    linkProject: async (zoneId, url) => {
      try {
        const updated = await source.linkClaudeProject(zoneId, url);
        const zone = scene.zone(zoneId);
        if (zone) zone.dept.claudeProjectUrl = updated.claudeProjectUrl;
        overlay.toast(
          fallback ? 'DB未接続のため、この紐づけは保存されません' : `「${updated.name}」にプロジェクトを紐づけました`,
        );
        if (updated.claudeProjectUrl) window.location.href = toClaudeDesktopUrl(updated.claudeProjectUrl);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : '紐づけに失敗しました' };
      }
    },
    linkSession: async (agentId, url, open = true) => {
      const a = scene.agents.get(agentId);
      const session = sessionOf(a?.sessionId);
      if (!a || !session) return { ok: false, error: 'この Claude のセッションが見つかりません' };
      try {
        const updated = await source.linkSessionUrl(session.id, url);
        sessions[sessions.indexOf(session)] = { ...session, url: updated.url };
        syncState(session.id);
        overlay.toast(fallback ? 'DB未接続のため、この紐づけは保存されません' : `「${a.name}」にセッションを紐づけました`);
        if (open && updated.url) window.location.href = desktopOpenUrl(updated.url);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : '紐づけに失敗しました' };
      }
    },
    claudeCodeCandidates: () => source.getClaudeCodeCandidates(),
    sessionTitle: (sessionId) => sessionOf(sessionId)?.title,
    linkClaudeCode: async (agentId, claudeCodeSessionId) => {
      const a = scene.agents.get(agentId);
      const session = sessionOf(a?.sessionId);
      if (!a || !session) return { ok: false, error: 'この Claude のセッションが見つかりません' };
      try {
        const updated = await source.linkClaudeCode(session.id, claudeCodeSessionId);
        sessions[sessions.indexOf(session)] = updated;
        syncState(session.id);
        overlay.toast(claudeCodeSessionId ? `「${a.name}」を Claude Code と連携しました` : `「${a.name}」の Claude Code 連携を解除しました`);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : '連携できませんでした' };
      }
    },
    deleteDepartment: async (zoneId) => {
      const name = scene.zone(zoneId)?.dept.name ?? '';
      try {
        await source.deleteDepartment(zoneId);
        // サーバーでは部署のセッションも消えているので、画面のデータからも外す
        sessions = sessions.filter((s) => s.departmentId !== zoneId);
        products = products.filter((p) => p.departmentId !== zoneId);
        cards.setProducts(products);
        relayout(departments.filter((d) => d.id !== zoneId));
        overlay.toast(`部署「${name}」を削除しました`);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : '部署を削除できませんでした' };
      }
    },
    createDepartment: async (name) => {
      try {
        const dept = await source.createDepartment(name);
        relayout([...departments, dept]);
        scene.scrollToZone(dept.id);
        overlay.toast(`部署「${dept.name}」を追加しました`);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : '部署を追加できませんでした' };
      }
    },
    deleteSession: async (agentId) => {
      const a = scene.agents.get(agentId);
      const session = sessionOf(a?.sessionId);
      if (!a || !session) return { ok: false, error: 'この Claude のセッションが見つかりません' };
      try {
        await source.deleteSession(session.id);
        sessions.splice(sessions.indexOf(session), 1);
        scene.removeAgent(a.id); // Claude と机が消える（部署カードとヘッダーも更新）
        if (session.url) {
          overlay.toast(`「${a.name}」を削除しました。Claude Desktop 側のセッションは開いた画面で削除してください`);
          window.location.href = desktopOpenUrl(session.url);
        } else {
          overlay.toast(fallback ? 'DB未接続のため、この削除は保存されません' : `「${a.name}」を削除しました`);
        }
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : '削除に失敗しました' };
      }
    },
    suggestName: (zoneId) => {
      const names = new Set(scene.agentsIn(zoneId).map((a) => a.name));
      if (!names.has('Claude')) return 'Claude';
      let n = 2;
      while (names.has(`Claude ${n}`)) n++;
      return `Claude ${n}`;
    },
    renameAgent: async (agentId, name) => {
      const a = scene.agents.get(agentId);
      const session = sessionOf(a?.sessionId);
      if (!a || !session) return { ok: false, error: 'この Claude のセッションが見つかりません' };
      try {
        const updated = await source.renameSession(session.id, name);
        sessions[sessions.indexOf(session)] = { ...session, title: updated.title };
        a.name = updated.title;
        overlay.setAgentName(a);
        refreshZone(a.zoneId);
        overlay.toast(fallback ? 'DB未接続のため、この変更は保存されません' : `名前を「${updated.title}」に変更しました`);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : '名前を変更できませんでした' };
      }
    },
    addSession: async (zoneId, name, kind) => {
      try {
        const { linkToken, ...created } = await source.createSession(zoneId, name, kind);
        sessions.push(created);
        const agent = seat(created);
        if (!agent) return { ok: false, error: '席に着けませんでした' };
        syncState(created.id);
        const dept = scene.zone(zoneId)?.dept.name ?? '';
        overlay.toast(fallback ? 'DB未接続のため、この追加は保存されません' : `${dept}に「${agent.name}」が着席しました`);
        const openUrl = newSessionOpenUrl(kind, { department: dept, name: agent.name, token: linkToken });
        return { ok: true, agentId: agent.id, openUrl };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : '追加に失敗しました' };
      }
    },
  });

  if (import.meta.env.DEV) Object.assign(window, { __claudeCompany: { scene, cards, dialogs } });

  /** Claude の状態をセッションに合わせる（未紐づけ=❗、あとはフックで届いた状態） */
  const syncState = (sessionId: string) => {
    const a = scene.agents.get(`claude:${sessionId}`);
    if (!a) return;
    const session = sessionOf(sessionId);
    scene.setAgentKind(a, sessionKindOf(session)); // Claude Code=サングラス＋ヘッドホン、チャット=ノートPC、Cowork=作業着
    director.setState(a, agentStateOf(session));
    refreshZone(a.zoneId);
  };
  sessions.forEach((s) => syncState(s.id));

  // フックで変わったセッションの状態を、サーバーからリアルタイムに受け取る
  if (!fallback) {
    const events = new EventSource('/api/events');
    // 作成した Code のセッションが送信されて結びついた → url・連携・状態をまとめて差し替える
    events.addEventListener('session-linked', (ev) => {
      const { session } = JSON.parse((ev as MessageEvent<string>).data) as { session: Session };
      const i = sessions.findIndex((s) => s.id === session.id);
      if (i < 0) return;
      sessions[i] = session;
      syncState(session.id);
      const agentId = `claude:${session.id}`;
      overlay.toast(`「${session.title}」が Claude Code のセッションに紐づきました`);
      dialogs.sessionLinked(agentId);
    });
    events.addEventListener('session-status', (ev) => {
      const { sessionId, status, claudeDesktopSessionId } = JSON.parse((ev as MessageEvent<string>).data) as {
        sessionId: string;
        status: Session['status'];
        claudeDesktopSessionId?: string;
      };
      const i = sessions.findIndex((s) => s.id === sessionId);
      if (i < 0) return;
      sessions[i] = {
        ...sessions[i],
        status,
        claudeCodeConnected: true,
        ...(claudeDesktopSessionId ? { claudeDesktopSessionId } : {}),
      };
      syncState(sessionId);
    });
  }
}

void main();
