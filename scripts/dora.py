"""DORA: считает 4 метрики по истории репозитория через GitHub API.

Запуск (токен берётся из переменной окружения, в коде его нет):
    GH_TOKEN=...  GH_REPO=owner/repo  python scripts/dora.py

Определения (см. docs/dora-definitions.md):
  * развёртывание = день, когда в main попал код с зелёным запуском workflow
    (по умолчанию ci.yml); за день считается одно развёртывание (последний зелёный прогон).
    DEPLOY_MODE=ci считает каждый зелёный прогон, DEPLOY_MODE=pr только влитые PR
  * время от коммита до развёртывания = время зелёного прогона минус время коммита
  * неудачное изменение = в течение 24 часов после развёртывания пошёл коммит или PR
    со словом revert / hotfix / rollback / откат (список слов можно поменять FIX_WORDS)
  * время восстановления = из docs/incidents.csv (opened,restored), а если файла нет,
    то от неудачного развёртывания до развёртывания с исправлением

Настройки через переменные окружения (необязательные):
  DAYS=30  DEPLOY_WORKFLOW=ci.yml  DEPLOY_BRANCH=main  DEPLOY_MODE=daily|ci|pr  TZ_NAME=Asia/Yekaterinburg
  FIX_WORDS=revert,hotfix,rollback,откат   INCIDENTS_CSV=docs/incidents.csv
"""
import json
import os
import sys

import pandas as pd
import requests

REPO = os.environ.get("GH_REPO", "")
TOKEN = os.environ.get("GH_TOKEN", "")
WORKFLOW = os.environ.get("DEPLOY_WORKFLOW", "ci.yml")
BRANCH = os.environ.get("DEPLOY_BRANCH", "main")
MODE = os.environ.get("DEPLOY_MODE", "daily")
TZ = os.environ.get("TZ_NAME", "Asia/Yekaterinburg")
DAYS = int(os.environ.get("DAYS", "30"))
INCIDENTS_CSV = os.environ.get("INCIDENTS_CSV", "docs/incidents.csv")
FAIL_WINDOW_H = 24
FIX_WORDS = tuple(w.strip().lower() for w in os.environ.get("FIX_WORDS", "revert,hotfix,rollback,откат").split(",") if w.strip())
FIX_LABELS = {"hotfix", "rollback", "revert"}
OUT = "data"


def gh(path, params=None):
    url = f"https://api.github.com/repos/{REPO}/{path}"
    headers = {"Authorization": f"Bearer {TOKEN}", "Accept": "application/vnd.github+json"}
    r = requests.get(url, headers=headers, params=params, timeout=30)
    r.raise_for_status()
    return r.json()


def paginate(path, key=None, params=None, max_pages=10):
    items = []
    for page in range(1, max_pages + 1):
        p = dict(params or {})
        p.update(per_page=100, page=page)
        data = gh(path, p)
        chunk = data[key] if key else data
        items += chunk
        if len(chunk) < 100:
            break
    return items


def ts(x):
    return pd.to_datetime(x, utc=True)


def load_deployments():
    runs = paginate(
        f"actions/workflows/{WORKFLOW}/runs",
        key="workflow_runs",
        params={"branch": BRANCH, "status": "success"},
    )
    rows = []
    for r in runs:
        hc = r.get("head_commit") or {}
        rows.append({
            "run_id": r["id"],
            "sha": r["head_sha"],
            "commit_time": ts(hc.get("timestamp") or r["created_at"]),
            "message": (hc.get("message") or "").split("\n")[0],
            "deployed_at": ts(r["updated_at"]),
            "url": r["html_url"],
        })
    cols = ["run_id", "sha", "commit_time", "message", "deployed_at", "url"]
    return pd.DataFrame(rows, columns=cols).sort_values("deployed_at").reset_index(drop=True)


def load_prs():
    pulls = paginate("pulls", params={"state": "closed", "base": BRANCH, "sort": "updated", "direction": "desc"})
    return [p for p in pulls if p.get("merged_at")]


def has_fix_word(text):
    t = (text or "").lower()
    return any(w in t for w in FIX_WORDS)


def is_fix_pr(pr):
    labels = {label["name"].lower() for label in pr.get("labels", [])}
    return has_fix_word(pr.get("title")) or bool(labels & FIX_LABELS)


def deployment_for(dep, sha, merged_at):
    hit = dep[dep["sha"] == sha]
    if len(hit):
        return hit.iloc[0]["deployed_at"]
    later = dep[dep["deployed_at"] >= merged_at]
    return later.iloc[0]["deployed_at"] if len(later) else pd.NaT


def main():
    if not REPO or not TOKEN:
        sys.exit("Задайте переменные окружения GH_REPO (owner/repo) и GH_TOKEN.")
    os.makedirs(OUT, exist_ok=True)

    dep_all = load_deployments()
    if dep_all.empty:
        sys.exit(f"Нет успешных запусков {WORKFLOW} на ветке {BRANCH}.")
    prs = load_prs()

    cutoff = pd.Timestamp.now(tz="UTC") - pd.Timedelta(days=DAYS)
    dep = dep_all[dep_all["deployed_at"] >= cutoff].reset_index(drop=True)

    if MODE == "daily":  # один день = одно развёртывание (последний зелёный прогон дня)
        day = dep["deployed_at"].dt.tz_convert(TZ).dt.date
        dep = dep.groupby(day, sort=True).tail(1).reset_index(drop=True)
    if MODE == "pr":  # только влитые PR
        merged_shas = {p.get("merge_commit_sha") for p in prs}
        dep = dep[dep["sha"].isin(merged_shas)].reset_index(drop=True)
    if dep.empty:
        sys.exit(f"За последние {DAYS} дн. нет развёртываний. Попробуйте DAYS=90.")

    # --- время от коммита до развёртывания (lead time) ---
    if MODE == "daily":
        # каждый коммит ждёт развёртывания дня (последний зелёный прогон дня)
        win = dep_all[dep_all["deployed_at"] >= cutoff].copy()
        day = win["deployed_at"].dt.tz_convert(TZ).dt.date
        day_deploy = win.groupby(day)["deployed_at"].transform("max")
        lead = pd.DataFrame({
            "pr": win["sha"].str[:7],
            "title": win["message"],
            "first_commit": win["commit_time"],
            "merged_at": win["commit_time"],
            "deployed_at": day_deploy,
            "lead_hours": ((day_deploy - win["commit_time"]).dt.total_seconds() / 3600).clip(lower=0),
        }).reset_index(drop=True)
    else:
        lead = pd.DataFrame({
            "pr": dep["sha"].str[:7],
            "title": dep["message"],
            "first_commit": dep["commit_time"],
            "merged_at": dep["commit_time"],
            "deployed_at": dep["deployed_at"],
            "lead_hours": ((dep["deployed_at"] - dep["commit_time"]).dt.total_seconds() / 3600).clip(lower=0),
        })

    # --- неудачные изменения: события-исправления (коммиты и PR) ---
    fixes = []  # (время исправления, когда оно развёрнуто)
    for _, r in dep_all.iterrows():
        if has_fix_word(r["message"]):
            fixes.append((r["commit_time"], r["deployed_at"]))
    for pr in prs:
        if is_fix_pr(pr):
            t = ts(pr["merged_at"])
            fixes.append((t, deployment_for(dep_all, pr.get("merge_commit_sha"), t)))

    dep["failed"] = False
    dep["restored_at"] = pd.Series([pd.NaT] * len(dep), dtype="datetime64[ns, UTC]")
    for t, restored in sorted(fixes, key=lambda x: x[0]):
        prev = dep[(dep["deployed_at"] < t) & ((t - dep["deployed_at"]) <= pd.Timedelta(hours=FAIL_WINDOW_H))]
        if prev.empty:
            continue
        idx = prev.index[-1]
        if dep.loc[idx, "failed"]:
            continue
        dep.loc[idx, "failed"] = True
        dep.loc[idx, "restored_at"] = restored if not pd.isna(restored) else t

    # --- время восстановления ---
    inc_rows = []
    if os.path.exists(INCIDENTS_CSV):
        inc = pd.read_csv(INCIDENTS_CSV)
        for _, r in inc.iterrows():
            if pd.isna(r.get("restored")) or pd.isna(r.get("opened")):
                continue
            hours = (ts(r["restored"]) - ts(r["opened"])).total_seconds() / 3600
            inc_rows.append({"incident": r.get("id", ""), "opened": ts(r["opened"]), "restored": ts(r["restored"]),
                             "mttr_hours": hours, "source": "incidents.csv"})
    else:
        for _, r in dep[dep["failed"]].iterrows():
            hours = (r["restored_at"] - r["deployed_at"]).total_seconds() / 3600
            inc_rows.append({"incident": r["run_id"], "opened": r["deployed_at"], "restored": r["restored_at"],
                             "mttr_hours": hours, "source": "proxy (deploy -> fix deploy)"})
    inc_df = pd.DataFrame(inc_rows, columns=["incident", "opened", "restored", "mttr_hours", "source"])

    # --- итоги ---
    first_d, last_d = dep["deployed_at"].min(), dep["deployed_at"].max()
    weeks = max((last_d - first_d).days / 7, 1)
    summary = {
        "mode": MODE,
        "days_window": DAYS,
        "period_start": str(first_d.date()),
        "period_end": str(last_d.date()),
        "deployments": len(dep),
        "deployments_per_week": round(len(dep) / weeks, 2),
        "lead_time_median_hours": round(float(lead["lead_hours"].median()), 2),
        "change_failure_rate_pct": round(100 * float(dep["failed"].mean()), 1),
        "failed_deployments": int(dep["failed"].sum()),
        "mttr_mean_hours": round(float(inc_df["mttr_hours"].mean()), 2) if len(inc_df) else None,
        "mttr_source": inc_df["source"].iloc[0] if len(inc_df) else None,
    }

    dep.to_csv(f"{OUT}/deployments.csv", index=False)
    lead.to_csv(f"{OUT}/lead_time.csv", index=False)
    inc_df.to_csv(f"{OUT}/incidents_calc.csv", index=False)
    with open(f"{OUT}/dora_summary.json", "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
