"""把新旧评估协议的对照结果画成图（P1-1/P1-2 的产物）。

数据来源：
- out/cv_summary.json：旧协议（全量调参 + 全量组特征），取 seed=42；
- out/nested/summary.json：新协议（折内调参 + 折内组特征），随机/分组两种切分。

只画已经在新协议下重跑过的模型；TabPFN 没有新协议结果，不出现在图里。
"""
from __future__ import annotations

import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

LAB = Path(__file__).resolve().parents[1]
OUT = LAB / "out"
MODELS = [("knn", "kNN"), ("logreg", "逻辑回归"), ("lightgbm", "LightGBM"), ("mlp", "MLP")]
SEED = 42

plt.rcParams["font.sans-serif"] = ["Microsoft YaHei", "SimHei", "DejaVu Sans"]
plt.rcParams["axes.unicode_minus"] = False
plt.rcParams["figure.dpi"] = 140


def load(path: Path) -> dict:
    if not path.is_file():
        raise SystemExit(f"缺少结果文件: {path}")
    return json.loads(path.read_text(encoding="utf-8"))


def main():
    old = load(OUT / "cv_summary.json")
    new = load(OUT / "nested" / "summary.json")

    labels, old_acc, old_auc = [], [], []
    newr_acc, newr_auc = [], []
    newg_acc, newg_auc = [], []

    for key, label in MODELS:
        old_key = f"{key}__seed{SEED}"
        r_key = f"{key}__random__seed{SEED}"
        g_key = f"{key}__group__seed{SEED}"
        if old_key not in old or r_key not in new or g_key not in new:
            print(f"[skip] {key}: 缺少旧协议或新协议结果")
            continue
        labels.append(label)
        old_acc.append(old[old_key]["metrics"]["accuracy"])
        old_auc.append(old[old_key]["metrics"]["roc_auc"])
        newr_acc.append(new[r_key]["metrics"]["accuracy"])
        newr_auc.append(new[r_key]["metrics"]["roc_auc"])
        newg_acc.append(new[g_key]["metrics"]["accuracy"])
        newg_auc.append(new[g_key]["metrics"]["roc_auc"])

    if not labels:
        raise SystemExit("没有可画的模型")

    x = np.arange(len(labels))
    width = 0.26
    colors = ["#9aa4b2", "#3b82f6", "#10b981"]

    fig, axes = plt.subplots(1, 2, figsize=(11, 4.2))
    for ax, old_v, r_v, g_v, title in [
        (axes[0], old_acc, newr_acc, newg_acc, "Accuracy"),
        (axes[1], old_auc, newr_auc, newg_auc, "ROC-AUC"),
    ]:
        ax.bar(x - width, old_v, width, label="旧协议 · 随机切分", color=colors[0])
        ax.bar(x, r_v, width, label="新协议 · 随机切分", color=colors[1])
        ax.bar(x + width, g_v, width, label="新协议 · 分组切分", color=colors[2])
        ax.set_xticks(x)
        ax.set_xticklabels(labels)
        ax.set_title(title)
        lo = min(old_v + r_v + g_v) - 0.02
        hi = max(old_v + r_v + g_v) + 0.01
        ax.set_ylim(max(0.0, lo), min(1.0, hi))
        ax.axhline(0, color="black", linewidth=0.6)
        ax.grid(axis="y", alpha=0.25)

    handles, legend_labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, legend_labels, loc="lower center", ncol=3, frameon=False)
    fig.suptitle("Spaceship Titanic：旧评估协议与新评估协议对照（seed=42）", fontsize=12)
    fig.tight_layout(rect=(0, 0.06, 1, 0.95))

    out = OUT / "nested" / "fig_protocol_compare.png"
    fig.savefig(out, bbox_inches="tight")
    plt.close(fig)
    print("已写出", out)
    for i, label in enumerate(labels):
        print(f"  {label}: 旧 {old_acc[i]:.4f}/{old_auc[i]:.4f}  "
              f"新随机 {newr_acc[i]:.4f}/{newr_auc[i]:.4f}  "
              f"新分组 {newg_acc[i]:.4f}/{newg_auc[i]:.4f}")


if __name__ == "__main__":
    main()
