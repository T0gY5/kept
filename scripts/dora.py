"""DORA: считает 4 метрики по истории репозитория через GitHub API.

Запуск (токен берётся из переменной окружения, в коде его нет):
    GH_TOKEN=...  GH_REPO=owner/repo  python scripts/dora.py

Определения (см. docs/dora-definitions.md):
  * развёртывание = PR, влитый в main, у которого зелёный запуск workflow
    (по умолчанию ci.yml). Прямые пуши в main не считаются.
  * неудачное изменение = в течение 24 часов после развёртывания влит PR с
    revert / hotfix / rollback в названии или с такой меткой
  * время восстановления = из docs/incidents.csv (opened,restored), а если файла
    нет, то от неудачного развёртывания до развёртывания с исправлением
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
INCIDENTS_CSV = os.environ.get("INCIDENTS_CSV", "docs/incidents.csv")
FAIL_WINDOW_H = 24
FIX_WORDS = ("revert", "hotfix", "rollback", "откат")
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
    rows = [
        {"run_id": r["id"], "sha": r["head_sha"], "deployed_at": ts(r["updated_at"]), "url": r["html_url"]}
        for r in runs
    ]
    df = pd.DataFrame(rows, columns=["run_id", "sha", "deployed_at", "url"])
    return df.sort_values("deployed_at").reset_index(drop=True)


def load_prs():
    pulls = paginate("pulls", params={"state": "closed", "base": BRANCH, "sort": "updated", "direction": "desc"})
    return [p for p in pulls if p.get("merged_at")]


def is_fix(pr):
    title = (pr.get("title") or "").lower()
    labels = {l["name"].lower() for l in pr.get("labels", [])}
    return any(w in title for w in FIX_WORDS) or bool(labels & FIX_LABELS)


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

    dep = load_deployments()
    if dep.empty:
        sys.exit(f"Нет успешных запусков {WORKFLOW} на ветке {BRANCH}.")
    prs = load_prs()

    # Развёртывание = влитый в main PR, для которого есть зелёный прогон CI.
    # (DEPLOY_MODE=ci вернёт старый режим: каждый зелёный прогон на main.)
    if os.environ.get("DEPLOY_MODE", "pr") == "pr":
        merged_shas = {p.get("merge_commit_sha") for p in prs}
        dep = dep[dep["sha"].isin(merged_shas)].reset_index(drop=True)
        if dep.empty:
            sys.exit("Нет влитых PR с зелёным CI на main.")

    # --- время от первого коммита PR до развёртывания (lead time) ---
    lead_rows = []
    for pr in prs:
        commits = gh(f"pulls/{pr['number']}/commits", {"per_page": 100})
        first = min(ts(c["commit"]["author"]["date"]) for c in commits)
        merged = ts(pr["merged_at"])
        deployed = deployment_for(dep, pr.get("merge_commit_sha"), merged)
        if pd.isna(deployed):
            continue
        lead_rows.append({
            "pr": pr["number"], "title": pr["title"], "first_commit": first,
            "merged_at": merged, "deployed_at": deployed,
            "lead_hours": (deployed - first).total_seconds() / 3600,
        })
    lead = pd.DataFrame(lead_rows, columns=["pr", "title", "first_commit", "merged_at", "deployed_at", "lead_hours"])

    # --- неудачные изменения ---
    dep["failed"] = False
    dep["restored_at"] = pd.Series([pd.NaT] * len(dep), dtype="datetime64[ns, UTC]")
    for pr in prs:
        if not is_fix(pr):
            continue
        t = ts(pr["merged_at"])
        prev = dep[(dep["deployed_at"] < t) & ((t - dep["deployed_at"]) <= pd.Timedelta(hours=FAIL_WINDOW_H))]
        if prev.empty:
            continue
        idx = prev.index[-1]
        dep.loc[idx, "failed"] = True
        fix_deploy = deployment_for(dep, pr.get("merge_commit_sha"), t)
        dep.loc[idx, "restored_at"] = fix_deploy if not pd.isna(fix_deploy) else t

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
        "period_start": str(first_d.date()),
        "period_end": str(last_d.date()),
        "deployments": int(len(dep)),
        "deployments_per_week": round(len(dep) / weeks, 2),
        "lead_time_median_hours": round(float(lead["lead_hours"].median()), 2) if len(lead) else None,
        "change_failure_rate_pct": round(100 * float(dep["failed"].mean()), 1),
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
