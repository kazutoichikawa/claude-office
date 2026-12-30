import { spawn } from 'node:child_process';
import { accessSync, constants, createWriteStream } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as repo from '@server/repository';
import { readTranscriptReply } from '@server/lib/transcript';
import { buildStepPrompt, detectSkillUse, outputDirName, type FlowRun, type FlowTrigger } from '@/domain/flow';
import { parseResultLine, type StepResult } from '@/domain/claudeCodeOutput';
import { errorForLog, withoutSecrets } from '@/domain/secrets';
import { isClaudeCodeSessionId } from '@/domain/sessionState';

/** アプリのフォルダ（outputs/ をここに作る） */
export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** 1工程の実行の上限時間 */
const STEP_TIMEOUT_MS = 30 * 60 * 1000;

interface Job {
  sessionId: string;
  trigger: FlowTrigger;
  prevResult?: string;
  parentRunId: string | null;
}

/** 1ターン（UserPromptSubmit から Stop まで）で使ったスキル。byApp=アプリの裏実行のターン */
interface Turn {
  skill: string | null;
  prompt: string | null;
  byApp: boolean;
}

export interface FlowRunnerDeps {
  publish(run: FlowRun): void;
  /** Webhook の URL の土台（例 http://localhost:8787） */
  baseUrl: string;
}

/**
 * フローの工程を動かす。
 * - runStep：セッションの続きとして `claude -p --resume` を裏で実行し、結果を記録して outputs/ に残し、成功したら次の工程へ
 * - completeFromWebhook：工程の Webhook が叩かれたら、その工程を完了として次の工程へ
 * - onHook：Desktop で手でスキルを使い終えた（Stop）ことを検知し、記録を残して次の工程へ
 */
export class FlowRunner {
  /** アプリが裏実行しているセッション */
  private running = new Set<string>();
  /** 実行中のセッションに来た工程の順番待ち */
  private queues = new Map<string, Job[]>();
  private turns = new Map<string, Turn>();

  constructor(private readonly deps: FlowRunnerDeps) {}

  private publish(run: FlowRun): void {
    this.deps.publish(run);
  }

  /** 工程の Webhook の URL */
  webhookUrl(token: string): string {
    return `${this.deps.baseUrl}/api/flow/hook/${token}`;
  }

  /**
   * 工程の Webhook が叩かれた：その工程を完了として記録し、次へ進む。アプリが裏で実行中なら受け付けない
   */
  async completeFromWebhook(token: string, resultText: string): Promise<'ok' | 'not-found' | 'busy'> {
    const step = await repo.findStepByWebhookToken(token);
    if (!step) return 'not-found';
    if (this.running.has(step.sessionId)) return 'busy';
    const session = await repo.getSession(step.sessionId);
    if (!session?.departmentId) return 'not-found';
    const dept = (await repo.listDepartments()).find((d) => d.id === session.departmentId);
    const { rel, abs } = await this.makeOutputDir(dept?.name ?? session.departmentId, session.title);
    const run = await repo.createFlowRun({
      departmentId: session.departmentId,
      sessionId: session.id,
      skill: step.skill,
      trigger: 'webhook',
      parentRunId: null,
      outputDir: rel,
    });
    this.publish(run);
    await this.finish(run, abs, {
      ok: true,
      result: { isError: false, text: resultText, permissionDenials: [] },
      error: null,
      prompt: null,
    });
    return 'ok';
  }

  /** 工程を実行する（そのセッションが実行中なら順番待ち） */
  runStep(job: Job): void {
    if (this.running.has(job.sessionId)) {
      const q = this.queues.get(job.sessionId) ?? [];
      q.push(job);
      this.queues.set(job.sessionId, q);
      return;
    }
    this.running.add(job.sessionId);
    void this.execute(job)
      .catch((e) => console.error('[flow] 実行に失敗しました', errorForLog(e)))
      .finally(() => {
        this.running.delete(job.sessionId);
        const next = this.queues.get(job.sessionId)?.shift();
        if (next) this.runStep(next);
      });
  }

  private async execute(job: Job): Promise<void> {
    const session = await repo.getSession(job.sessionId);
    const step = await repo.getFlowStep(job.sessionId);
    if (!session?.departmentId || !step) return; // 工程が消えた
    const dept = (await repo.listDepartments()).find((d) => d.id === session.departmentId);
    const prompt = buildStepPrompt(step.skill, step.args, job.prevResult);
    const { rel, abs } = await this.makeOutputDir(dept?.name ?? session.departmentId, session.title);
    const run = await repo.createFlowRun({
      departmentId: session.departmentId,
      sessionId: session.id,
      skill: step.skill,
      trigger: job.trigger,
      parentRunId: job.parentRunId,
      outputDir: rel,
    });
    this.publish(run);
    await writeFile(path.join(abs, 'prompt.md'), `${prompt}\n`);

    let result: StepResult | null = null;
    let error: string | null = null;
    if (!isClaudeCodeSessionId(session.claudeCodeSessionId) || !session.claudeCodeCwd) {
      error = 'Claude Code のセッションと連携していない（または作業フォルダが分からない）ため実行できません';
    } else {
      ({ result, error } = await this.spawnClaude(session.claudeCodeSessionId, session.claudeCodeCwd, prompt, abs));
    }
    const ok = !error && !!result && !result.isError;
    // claude が返したエラーの文（「Not logged in · Please run /login」など）をそのまま見せる
    if (!error && !ok) error = result ? `スキルの実行がエラーで終わりました：${result.text || '（理由は log.jsonl を確認）'}` : '結果を受け取れませんでした';
    await this.finish(run, abs, { ok, result, error, prompt });
  }

  /** `claude -p --resume <id>` を作業フォルダで実行し、出力を log.jsonl に残して最終結果を返す */
  private spawnClaude(
    claudeCodeSessionId: string,
    cwd: string,
    prompt: string,
    outDir: string,
  ): Promise<{ result: StepResult | null; error: string | null }> {
    return new Promise((resolve) => {
      const bin = claudeBin();
      // 権限はそのセッションの設定どおり（許可済みの操作だけ。承認が要る操作は断られて続く）
      const args = ['-p', '--resume', claudeCodeSessionId, '--output-format', 'stream-json', '--verbose', prompt];
      const log = createWriteStream(path.join(outDir, 'log.jsonl'));
      let result: StepResult | null = null;
      let stderr = '';
      let buf = '';
      let settled = false;
      const done = (error: string | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        log.end();
        resolve({ result, error });
      };
      const child = spawn(bin, args, { cwd, env: withoutSecrets(process.env), stdio: ['ignore', 'pipe', 'pipe'] });
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        done(`${STEP_TIMEOUT_MS / 60000} 分を過ぎても終わらなかったため止めました`);
      }, STEP_TIMEOUT_MS);
      child.stdout.on('data', (chunk: Buffer) => {
        log.write(chunk);
        buf += chunk.toString('utf8');
        for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
          result = parseResultLine(buf.slice(0, i)) ?? result;
          buf = buf.slice(i + 1);
        }
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString('utf8')).slice(-4000);
      });
      child.on('error', (e) => done(`claude を起動できませんでした：${e.message}`));
      child.on('close', (code) => {
        if (buf) result = parseResultLine(buf) ?? result;
        done(code === 0 || result ? null : `claude が終了コード ${code} で終わりました。${stderr.trim()}`.trim());
      });
    });
  }

  /** 記録を締めて、outputs/ に結果を書き、成功なら次の工程を実行する */
  private async finish(
    run: FlowRun,
    abs: string,
    o: { ok: boolean; result: StepResult | null; error: string | null; prompt: string | null },
  ): Promise<void> {
    const text = o.result?.text ?? null;
    const denials = o.result?.permissionDenials ?? [];
    const done = await repo.finishFlowRun(run.id, { ok: o.ok, resultText: text, error: o.error, permissionDenials: denials });
    await writeFile(path.join(abs, 'result.md'), o.ok ? `${text ?? ''}\n` : `# 失敗\n\n${o.error ?? ''}\n\n${text ?? ''}\n`);
    await writeFile(
      path.join(abs, 'run.json'),
      `${JSON.stringify({ ...(done ?? run), permissionDenials: denials, prompt: o.prompt }, null, 2)}\n`,
    );
    if (done) this.publish(done);
    if (!o.ok) return; // 失敗したらフローを止める
    for (const to of await repo.flowSuccessors(run.sessionId)) {
      this.runStep({ sessionId: to, trigger: 'flow', prevResult: text ?? undefined, parentRunId: run.id });
    }
  }

  /** outputs/<部署>/<セッション>_<日時>（同じ秒に重なったら -2, -3 …） */
  private async makeOutputDir(department: string, session: string): Promise<{ rel: string; abs: string }> {
    const base = outputDirName(department, session, new Date());
    for (let n = 1; ; n++) {
      const rel = n === 1 ? base : `${base}-${n}`;
      const abs = path.join(APP_ROOT, rel);
      const exists = await stat(abs).then(() => true, () => false);
      if (exists) continue;
      await mkdir(abs, { recursive: true });
      return { rel, abs };
    }
  }

  /**
   * フックごとに呼ぶ（セッションに結びついたフックだけ）。Desktop で手で工程のスキルを使い終えたら、記録を残して次の工程を実行する。
   * アプリの裏実行のターンは数えない（その結果は runStep 側で扱う）
   */
  async onHook(
    sessionId: string,
    h: { hook_event_name?: unknown; tool_name?: unknown; tool_input?: unknown; prompt?: unknown; transcript_path?: unknown },
  ): Promise<void> {
    const skill = detectSkillUse(h);
    if (h.hook_event_name === 'UserPromptSubmit') {
      this.turns.set(sessionId, {
        skill,
        prompt: typeof h.prompt === 'string' ? h.prompt : null,
        byApp: this.running.has(sessionId),
      });
      return;
    }
    if (skill) {
      const t = this.turns.get(sessionId) ?? { skill: null, prompt: null, byApp: this.running.has(sessionId) };
      t.skill ??= skill;
      this.turns.set(sessionId, t);
      return;
    }
    if (h.hook_event_name !== 'Stop') return;
    const turn = this.turns.get(sessionId);
    this.turns.delete(sessionId);
    if (!turn || turn.byApp || !turn.skill) return;
    const step = await repo.getFlowStep(sessionId);
    if (!step || step.skill !== turn.skill) return;
    const session = await repo.getSession(sessionId);
    if (!session?.departmentId) return;
    const dept = (await repo.listDepartments()).find((d) => d.id === session.departmentId);
    const text = await readTranscriptReply(h.transcript_path);
    const { rel, abs } = await this.makeOutputDir(dept?.name ?? session.departmentId, session.title);
    const run = await repo.createFlowRun({
      departmentId: session.departmentId,
      sessionId,
      skill: step.skill,
      trigger: 'detected',
      parentRunId: null,
      outputDir: rel,
    });
    this.publish(run);
    if (turn.prompt) await writeFile(path.join(abs, 'prompt.md'), `${turn.prompt}\n`);
    await this.finish(run, abs, {
      ok: true,
      result: { isError: false, text: text ?? '', permissionDenials: [] },
      error: null,
      prompt: turn.prompt,
    });
  }
}

/**
 * 裏実行に使う claude コマンド：CLAUDE_BIN → PATH 上の claude → ~/.local/bin/claude（ネイティブ版の既定の場所）。
 * ターミナルの PATH に ~/.local/bin が無くても動くようにする
 */
function claudeBin(): string {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (dir && isExecutable(path.join(dir, 'claude'))) return 'claude';
  }
  const local = path.join(homedir(), '.local', 'bin', 'claude');
  return isExecutable(local) ? local : 'claude';
}

function isExecutable(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
