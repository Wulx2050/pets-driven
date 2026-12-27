import { ChevronRight, FilePlus2, Monitor, RotateCw, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { catalog, native } from "../api";
import type { Candidate } from "./types";

type Props = { done: (candidate?: Candidate) => void };
export function Picker({ done }: Props) {
  const [programs, fill] = useState<Candidate[]>([]);
  const [term, filter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const sequence = useRef(0);
  const discover = async (file: boolean) => {
    const n = ++sequence.current;
    setBusy(true);
    warn("");
    try {
      const list = await catalog(file);
      if (n !== sequence.current) return;
      if (file) {
        if (list[0]) done(list[0]);
      } else fill(list);
    } catch (e) {
      warn(String(e));
    } finally {
      if (n === sequence.current) setBusy(false);
    }
  };
  const refresh = useRef(discover);
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    void refresh.current(false);
    return () => {
      sequence.current++;
      el?.close();
    };
  }, []);
  const visible = programs.filter((p) =>
    `${p.name} ${p.path}`.toLowerCase().includes(term.toLowerCase().trim()),
  );
  return (
    <dialog ref={dialog} className="pr-picker" onCancel={() => done()} aria-label="添加应用">
      <div className="pr-modalhead">
        <h2>选择应用</h2>
        <button type="button" className="hh-icon" onClick={() => done()} aria-label="关闭选择">
          <X size={17} />
        </button>
      </div>
      <p>选一个正在运行的应用，或在本机选择程序文件。保存装扮后，再次打开就会自动识别。</p>
      <div className="pr-modaltools">
        <label className="pr-search">
          <Search size={16} />
          <input
            type="search"
            aria-label="搜索应用"
            value={term}
            placeholder="应用名或路径"
            onChange={(e) => filter(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="hh-subtle"
          disabled={busy}
          onClick={() => discover(false)}
          aria-label="刷新窗口"
        >
          <RotateCw size={15} />
        </button>
        <button
          type="button"
          className="hh-subtle"
          disabled={busy || !native}
          onClick={() => discover(true)}
        >
          <FilePlus2 size={15} />
          选择 .exe
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="pr-choices">
        {busy ? (
          <p>正在查找窗口…</p>
        ) : visible.length === 0 ? (
          <p>
            {!native
              ? "请在 Windows 客户端中添加应用。"
              : term
                ? "没有匹配的程序，试试选择 .exe。"
                : "暂时没有可以添加的窗口。可以直接选择 .exe。"}
          </p>
        ) : (
          visible.map((p) => (
            <button key={p.ticket} type="button" title={p.path} onClick={() => done(p)}>
              <Monitor size={18} />
              <span>
                <strong>{p.name}</strong>
                <small dir="auto">{p.path}</small>
              </span>
              <small>{p.existing ? "已添加" : `${p.windows} 个窗口`}</small>
              <ChevronRight size={14} />
            </button>
          ))
        )}
      </div>
    </dialog>
  );
}
