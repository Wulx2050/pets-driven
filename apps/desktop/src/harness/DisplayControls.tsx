import { ChevronLeft, ChevronRight, Layers, Minus, PinOff, Plus } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { on, sessionPage } from "./api";
import {
  type Action,
  type Group,
  type Limits,
  limitFor,
  MAX_PER_TYPE,
  type Members,
  type Phase,
  type Provider,
  phases,
  providers,
  type Resident,
  roles,
  setLimit,
  type View,
} from "./model";

type Props = { view: View; send: (a: Action) => Promise<void> };
const isProvider = (key: string): key is Provider => providers.some((p) => p === key);
const title = (key: string, group?: Group) =>
  isProvider(key) ? roles[key].name : (group?.name ?? key);
const subtitle = (key: string) => (isProvider(key) ? roles[key].app : key.split(":")[0]);

function Counter({
  value,
  commit,
  label,
}: {
  value: number;
  commit: (n: number) => void;
  label: string;
}) {
  const [draft, write] = useState(String(value));
  useEffect(() => write(String(value)), [value]);
  function change(raw: number) {
    const n = Math.min(MAX_PER_TYPE, Math.max(1, Math.trunc(raw)));
    write(String(n));
    if (n !== value) commit(n);
  }
  return (
    <div className="hh-counter">
      <button
        type="button"
        aria-label={`${label}减一`}
        onClick={() => change(value - 1)}
        disabled={value === 1}
      >
        <Minus size={14} />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min="1"
        max={MAX_PER_TYPE}
        value={draft}
        aria-label={label}
        onFocus={(e) => e.target.select()}
        onChange={(e) => write(e.target.value)}
        onBlur={() => change(draft ? Number(draft) : value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") write(String(value));
        }}
      />
      <button
        type="button"
        aria-label={`${label}加一`}
        disabled={value >= MAX_PER_TYPE}
        onClick={() => change(value + 1)}
      >
        <Plus size={14} />
      </button>
    </div>
  );
}

export function LimitsPanel({ view, send }: Props) {
  const opts = view.options,
    l = opts.limits;
  const update = (limits: Limits) => void send({ type: "options", options: { ...opts, limits } });
  const keys = [
    ...new Set([...providers, ...view.groups.map((g) => g.key), ...Object.keys(l.byType)]),
  ];
  return (
    <>
      <div className="hh-section">
        <h3>
          <Layers size={17} />
          同类桌宠合并
        </h3>
        <button
          className="hh-link"
          type="button"
          onClick={() => update({ separate: false, uniform: 1, byType: {} })}
        >
          每类只留一只
        </button>
      </div>
      <section className="hh-paper hh-limits">
        <div className="hh-pref">
          <div>
            <strong>每类显示上限</strong>
            <p>同一角色共用名额，超出的会话合并到第一只。每类可显示 1–{MAX_PER_TYPE} 只。</p>
          </div>
          <div className="hh-tabs">
            {[false, true].map((separate) => (
              <button
                key={String(separate)}
                className={l.separate === separate ? "chosen" : ""}
                type="button"
                aria-pressed={l.separate === separate}
                onClick={() => update({ ...l, separate })}
              >
                {separate ? "分别设置" : "统一数量"}
              </button>
            ))}
          </div>
        </div>
        <div className="hh-pref">
          <div>
            <strong>{l.separate ? "未单独设置的类型" : "所有类型"}</strong>
            <p>
              {l.separate ? "新来访的宠物也会使用这个上限。" : "适用于三个角色及每一种来访宠物。"}
            </p>
          </div>
          <Counter
            value={l.uniform}
            commit={(uniform) => update({ ...l, uniform })}
            label="统一显示上限"
          />
        </div>
        {l.separate &&
          keys.map((key) => {
            const group = view.groups.find((g) => g.key === key);
            const name = title(key, group);
            return (
              <div className="hh-pref" key={key}>
                <div>
                  <strong>
                    {name}
                    <small>{subtitle(key)}</small>
                  </strong>
                  <p>{group ? `${group.count} 个实例，桌面显示 ${group.shown} 只` : "暂未在场"}</p>
                </div>
                <div className="hh-type-ops">
                  {key in l.byType ? (
                    <button
                      className="hh-link"
                      type="button"
                      onClick={() => {
                        const byType = { ...l.byType };
                        delete byType[key];
                        update({ ...l, byType });
                      }}
                    >
                      跟随统一值
                    </button>
                  ) : (
                    <span>跟随统一值</span>
                  )}
                  <Counter
                    value={limitFor(l, key)}
                    commit={(n) => update(setLimit(l, key, n))}
                    label={`${name}显示上限`}
                  />
                </div>
              </div>
            );
          })}
        <div className="hh-pref">
          <div>
            <strong>放置位置</strong>
            <p>拖到任意位置后松手即固定，右键可恢复自由活动。位置会随类型和序号保存。</p>
          </div>
          <button
            type="button"
            className="hh-subtle"
            disabled={!Object.keys(opts.positions).length}
            onClick={() => send({ type: "resetPositions" })}
          >
            <PinOff size={15} />
            全部恢复自由活动
          </button>
        </div>
      </section>
    </>
  );
}

export function GroupButton({ view, send, group }: { group: Group } & Props) {
  if (group.count <= 1) return null;
  const shrink = group.shown > 1;
  const next = shrink ? 1 : Math.min(6, group.count);
  return (
    <button
      className="hh-link"
      type="button"
      title={shrink ? "该类型合并成一只" : "只更改该类型的显示上限"}
      aria-label={title(group.key, group) + (shrink ? "合并为一只" : `展开至${next}只`)}
      onClick={() =>
        send({
          type: "options",
          options: { ...view.options, limits: setLimit(view.options.limits, group.key, next) },
        })
      }
    >
      {shrink ? "合并" : group.count > 6 ? "展开 6 只" : "展开"}
    </button>
  );
}

export function Sessions({
  view,
  send,
  children,
  attention,
}: Props & { children: (rows: Resident[]) => ReactNode; attention?: string }) {
  const [name, setGroup] = useState(attention ?? "");
  const [phase, setPhase] = useState<Phase | "" | "attention">(
    attention !== undefined ? "attention" : "",
  );
  const [number, search] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Members>({ rows: [], total: 0, page: 0, pages: 1 });
  const [rev, setRevision] = useState(0);
  const [error, setError] = useState(false);
  const group = view.groups.some((g) => g.key === name) ? name : "";
  useEffect(() => {
    const sub = on<number>("harness-revision", setRevision);
    return () => {
      void sub.then((f) => f());
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the two revision counters invalidate the current page without putting private session rows into the overlay snapshot.
  useEffect(() => {
    let live = true;
    void sessionPage({
      group: group || undefined,
      phase: phase === "attention" ? undefined : phase || undefined,
      attention: phase === "attention",
      number: Number(number) || undefined,
      page,
    })
      .then((next) => {
        if (live) {
          setData(next);
          setError(false);
          if (next.page !== page) setPage(next.page);
        }
      })
      .catch(() => {
        if (live) setError(true);
      });
    return () => {
      live = false;
    };
  }, [group, phase, number, page, view.sessionRevision, rev]);
  return (
    <>
      <section className="hh-groups" aria-label="分组概况">
        {view.groups.map((g) => {
          const t = g.totals;
          return (
            <div key={g.key} className={`hh-group${group === g.key ? " selected" : ""}`}>
              <button
                type="button"
                className="hh-select-group"
                onClick={() => {
                  setGroup(group === g.key ? "" : g.key);
                  setPage(0);
                  search("");
                  setPhase("");
                }}
              >
                <strong>
                  {title(g.key, g)}
                  <small>
                    {g.count} 个实例 · 显示 {g.shown} 只
                  </small>
                </strong>
                <span>
                  {[
                    t.waiting && `${t.waiting} 待确认`,
                    t.failed && `${t.failed} 出错`,
                    t.thinking + t.tool && `${t.thinking + t.tool} 工作`,
                    t.done && `${t.done} 完成`,
                    t.interrupted && `${t.interrupted} 中断`,
                    t.idle && `${t.idle} 空闲`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </button>
              <GroupButton view={view} send={send} group={g} />
            </div>
          );
        })}
      </section>
      <div className="hh-filters">
        <select
          aria-label="筛选类型"
          value={group}
          onChange={(e) => {
            setGroup(e.target.value);
            setPage(0);
          }}
        >
          <option value="">全部类型</option>
          {view.groups.map((g) => (
            <option key={g.key} value={g.key}>
              {title(g.key, g)} · {subtitle(g.key)}
            </option>
          ))}
        </select>
        <select
          aria-label="筛选状态"
          value={phase}
          onChange={(e) => {
            setPhase(e.target.value as typeof phase);
            setPage(0);
          }}
        >
          <option value="">全部状态</option>
          <option value="attention">待处理</option>
          {Object.entries(phases).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <input
          aria-label="会话编号"
          type="search"
          inputMode="numeric"
          value={number}
          placeholder="查编号"
          onChange={(e) => {
            search(e.target.value.replace(/\D/g, "").slice(0, 9));
            setPage(0);
          }}
        />
        <div className="hh-pagination">
          <span>{data.total} 条</span>
          <button
            type="button"
            aria-label="上一页"
            disabled={data.page === 0}
            onClick={() => setPage(data.page - 1)}
          >
            <ChevronLeft size={15} />
          </button>
          <span>
            {data.page + 1} / {data.pages}
          </span>
          <button
            type="button"
            aria-label="下一页"
            disabled={data.page + 1 >= data.pages}
            onClick={() => setPage(data.page + 1)}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>
      {error ? (
        <p className="hh-alert">读取会话失败，请重新识别。</p>
      ) : data.rows.length ? (
        children(data.rows)
      ) : (
        <p className="hh-note">
          {view.total ? "没有符合条件的会话。" : "启动客户端或添加试住伙伴后，会话会出现在这里。"}
        </p>
      )}
    </>
  );
}
