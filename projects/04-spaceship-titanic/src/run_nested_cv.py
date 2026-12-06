"""正确协议的评估：外层交叉验证 + 折内调参 + 折内组特征。

对应交接文档 P1-1 / P1-2 / P1-3：

- P1-1：超参数搜索只在**外层训练折**内执行（GridSearchCV 的 cv 是在训练折内部再切的内层 CV），
  外层验证折不参与调参。旧的 tune.py 在完整训练集上选参、主实验又在同一批数据上做 5 折，
  验证折信息已经进入超参数选择。
- P1-2：组聚合特征（组消费总量、组内年龄均值、组内舱位中位数……）由
  GroupAggregateFeatures 在训练折内 fit，验证折只做 transform；同时提供按 Group 分组的
  StratifiedGroupKFold 对照，避免同组乘客跨折造成乐观偏差。
- P1-3：缓存键包含参数、数据哈希、代码哈希、切分方式与 no_tuning，指纹不一致就重算，
  不再只看 ``name__seed.npz`` 是否存在。

用法：
    python src/run_nested_cv.py --models knn --modes group,random --seeds 42
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.metrics import accuracy_score, f1_score, roc_auc_score
from sklearn.model_selection import GridSearchCV, StratifiedGroupKFold, StratifiedKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

sys.path.insert(0, str(Path(__file__).resolve().parent))
from models import MODEL_SPECS  # noqa: E402

LAB = Path(__file__).resolve().parents[1]
OUT = LAB / "out" / "nested"

SPEND = ["RoomService", "FoodCourt", "ShoppingMall", "Spa", "VRDeck"]
CAT_COLS = ["HomePlanet", "Destination", "Deck", "Side", "CryoSleep", "VIP"]
NUM_COLS = [
    "Age", "RoomService", "FoodCourt", "ShoppingMall", "Spa", "VRDeck",
    "TotalSpend", "LuxurySpend", "BasicSpend", "SpendTypes", "NoSpend",
    "CabinNumFilled", "MemberNum", "GroupSize", "IsAlone",
    "GroupDeckNunique", "GroupPlanetNunique", "GroupSpendSum",
    "GroupCryoCount", "AgeMinusGroupMean", "IsChild", "CryoNoSpend",
]
LOG_COLS = [
    "RoomService", "FoodCourt", "ShoppingMall", "Spa", "VRDeck",
    "TotalSpend", "LuxurySpend", "BasicSpend", "GroupSpendSum",
]


def row_features(df: pd.DataFrame) -> pd.DataFrame:
    """只依赖单行的派生特征；跨样本统计量放到 GroupAggregateFeatures。"""
    d = df.copy()
    pid = d["PassengerId"].str.split("_", expand=True)
    d["Group"] = pid[0].astype(int)
    d["MemberNum"] = pid[1].astype(int)

    cabin = d["Cabin"].str.split("/", expand=True)
    d["Deck"] = cabin[0]
    d["CabinNum"] = pd.to_numeric(cabin[1], errors="coerce")
    d["Side"] = cabin[2]

    d["TotalSpend"] = d[SPEND].sum(axis=1, min_count=1)
    d["NoSpend"] = (d[SPEND].fillna(0).sum(axis=1) == 0).astype(int)
    d["LuxurySpend"] = d[["RoomService", "Spa", "VRDeck"]].sum(axis=1, min_count=1)
    d["BasicSpend"] = d[["FoodCourt", "ShoppingMall"]].sum(axis=1, min_count=1)
    d["SpendTypes"] = (d[SPEND].fillna(0) > 0).sum(axis=1)
    d["IsChild"] = np.where(d["Age"].isna(), np.nan, (d["Age"] < 13).astype(float))
    return d


class GroupAggregateFeatures(BaseEstimator, TransformerMixin):
    """组聚合特征：fit 只统计训练折的组，transform 只查表。

    验证折里出现训练折没见过的组时用训练折全局均值填充，而不是把验证折自身的数据
    聚合进来——这正是旧实现的特征泄漏点。
    """

    STAT_COLS = [
        "GroupSize", "GroupDeckNunique", "GroupPlanetNunique",
        "GroupSpendSum", "GroupCryoCount", "GroupAgeMean", "CabinNumGroupMedian",
    ]

    def fit(self, X: pd.DataFrame, y=None):
        grouped = X.groupby("Group")
        self.group_stats_ = pd.DataFrame({
            "GroupSize": grouped.size(),
            "GroupDeckNunique": grouped["Deck"].nunique(),
            "GroupPlanetNunique": grouped["HomePlanet"].nunique(),
            "GroupSpendSum": grouped["TotalSpend"].sum(),
            "GroupCryoCount": grouped["CryoSleep"].apply(lambda s: float(s.fillna(False).sum())),
            "GroupAgeMean": grouped["Age"].mean(),
            "CabinNumGroupMedian": grouped["CabinNum"].median(),
        })
        self.global_means_ = self.group_stats_.mean(numeric_only=True)
        return self

    def transform(self, X: pd.DataFrame) -> pd.DataFrame:
        out = X.copy()
        stats = self.group_stats_.reindex(out["Group"])
        for col in self.STAT_COLS:
            values = stats[col].to_numpy(dtype=float)
            values = np.where(np.isnan(values), float(self.global_means_[col]), values)
            out[col] = values

        out["IsAlone"] = (out["GroupSize"] == 1).astype(int)
        out["AgeMinusGroupMean"] = out["Age"] - out["GroupAgeMean"]
        out["CabinNumFilled"] = out["CabinNum"].fillna(out["CabinNumGroupMedian"])
        out["CryoNoSpend"] = np.where(
            out["CryoSleep"].isna(), np.nan,
            ((out["CryoSleep"] == True) & (out["NoSpend"] == 1)).astype(float))  # noqa: E712

        for col in LOG_COLS:
            out[col] = np.log1p(out[col].clip(lower=0))
        return out


def build_preprocessor() -> ColumnTransformer:
    return ColumnTransformer([
        ("num", Pipeline([("imp", SimpleImputer(strategy="median")),
                          ("sc", StandardScaler())]), NUM_COLS),
        ("cat", Pipeline([("imp", SimpleImputer(strategy="most_frequent")),
                          ("oh", OneHotEncoder(handle_unknown="ignore",
                                               sparse_output=False))]), CAT_COLS),
    ])


def build_pipeline(name: str, seed: int) -> Pipeline:
    spec = MODEL_SPECS[name]
    return Pipeline([
        ("group", GroupAggregateFeatures()),
        ("pre", build_preprocessor()),
        ("clf", spec["factory"](rs=seed)),
    ])


def outer_splits(mode: str, X: pd.DataFrame, y: np.ndarray, seed: int, folds: int):
    if mode == "group":
        splitter = StratifiedGroupKFold(n_splits=folds, shuffle=True, random_state=seed)
        return list(splitter.split(X, y, groups=X["Group"]))
    splitter = StratifiedKFold(n_splits=folds, shuffle=True, random_state=seed)
    return list(splitter.split(X, y))


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fingerprint(name: str, mode: str, seed: int, folds: int, no_tuning: bool) -> str:
    payload = {
        "model": name,
        "mode": mode,
        "seed": seed,
        "folds": folds,
        "no_tuning": no_tuning,
        "data_sha256": sha256_file(LAB / "raw" / "A-train.csv"),
        "script_sha256": sha256_file(Path(__file__)),
        "features_sha256": sha256_file(Path(__file__).resolve().parent / "features.py"),
        "model_spec_sha256": sha256_file(Path(__file__).resolve().parent / "models.py"),
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode("utf-8")).hexdigest()


def evaluate(name: str, mode: str, seed: int, folds: int, inner_folds: int,
             no_tuning: bool, X: pd.DataFrame, y: np.ndarray) -> dict:
    spec = MODEL_SPECS[name]
    fp = fingerprint(name, mode, seed, folds, no_tuning)
    OUT.mkdir(parents=True, exist_ok=True)
    cache_path = OUT / f"{name}__{mode}__seed{seed}.json"
    if cache_path.exists():
        cached = json.loads(cache_path.read_text(encoding="utf-8"))
        if cached.get("fingerprint") == fp:
            print(f"  [cache] {name} {mode} seed={seed}", flush=True)
            return cached
        print(f"  [cache-stale] {name} {mode} seed={seed} 指纹不一致，重新计算", flush=True)

    if no_tuning:
        grid = {}
    else:
        grid = spec["grid"]

    oof = np.zeros(len(y), dtype=float)
    fold_ids = np.zeros(len(y), dtype=int)
    fold_reports = []
    t0 = time.time()

    for k, (tr, va) in enumerate(outer_splits(mode, X, y, seed, folds)):
        tf = time.time()
        pipe = build_pipeline(name, seed)
        if grid:
            inner = StratifiedKFold(n_splits=inner_folds, shuffle=True, random_state=seed)
            search = GridSearchCV(pipe, grid, cv=inner, scoring="accuracy",
                                  n_jobs=1, refit=True)
            search.fit(X.iloc[tr], y[tr])
            best = search.best_estimator_
            best_params = {key.replace("clf__", ""): value
                           for key, value in search.best_params_.items()}
            inner_acc = float(search.best_score_)
        else:
            pipe.fit(X.iloc[tr], y[tr])
            best = pipe
            best_params = {}
            inner_acc = None

        proba = best.predict_proba(X.iloc[va])[:, 1]
        oof[va] = proba
        fold_ids[va] = k
        fold_reports.append({
            "fold": k,
            "n_train": int(len(tr)),
            "n_valid": int(len(va)),
            "inner_cv_acc": inner_acc,
            "best_params": best_params,
            "valid_acc": float(accuracy_score(y[va], (proba >= 0.5).astype(int))),
            "valid_roc_auc": float(roc_auc_score(y[va], proba)),
            "seconds": round(time.time() - tf, 1),
        })
        print(f"  fold {k}: {fold_reports[-1]['seconds']:6.1f}s "
              f"inner={inner_acc if inner_acc is None else round(inner_acc, 4)} "
              f"valid_acc={fold_reports[-1]['valid_acc']:.4f}", flush=True)

    pred = (oof >= 0.5).astype(int)
    metrics = {
        "accuracy": float(accuracy_score(y, pred)),
        "roc_auc": float(roc_auc_score(y, oof)),
        "f1": float(f1_score(y, pred)),
        "fold_acc_mean": float(np.mean([f["valid_acc"] for f in fold_reports])),
        "fold_acc_std": float(np.std([f["valid_acc"] for f in fold_reports], ddof=1)),
        "n": int(len(y)),
    }
    result = {
        "model": name,
        "label": spec["label"],
        "mode": mode,
        "seed": seed,
        "folds": folds,
        "inner_folds": inner_folds,
        "no_tuning": no_tuning,
        "fingerprint": fp,
        "metrics": metrics,
        "folds_report": fold_reports,
        "seconds": round(time.time() - t0, 1),
    }
    cache_path.write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"  -> {name} {mode} seed={seed}: acc={metrics['accuracy']:.4f} "
          f"auc={metrics['roc_auc']:.4f} 用时 {result['seconds']:.1f}s", flush=True)
    return result


def load_data() -> tuple[pd.DataFrame, np.ndarray]:
    train = pd.read_csv(LAB / "raw" / "A-train.csv")
    y = train["Transported"].astype(int).to_numpy()
    X = row_features(train)
    return X, y


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", default="knn,logreg,lightgbm")
    ap.add_argument("--modes", default="group,random")
    ap.add_argument("--seeds", default="42")
    ap.add_argument("--folds", type=int, default=5)
    ap.add_argument("--inner-folds", type=int, default=3)
    ap.add_argument("--no-tuning", action="store_true")
    args = ap.parse_args()

    X, y = load_data()
    print(f"数据 {X.shape}，组数 {X['Group'].nunique()}", flush=True)

    summary = {}
    for mode in [m.strip() for m in args.modes.split(",") if m.strip()]:
        for name in [m.strip() for m in args.models.split(",") if m.strip()]:
            for seed in [int(s) for s in args.seeds.split(",")]:
                print(f"\n=== {name} mode={mode} seed={seed} ===", flush=True)
                key = f"{name}__{mode}__seed{seed}"
                summary[key] = evaluate(name, mode, seed, args.folds,
                                        args.inner_folds, args.no_tuning, X, y)

    summary_path = OUT / "summary.json"
    merged = {}
    if summary_path.exists():
        merged = json.loads(summary_path.read_text(encoding="utf-8"))
    merged.update(summary)
    summary_path.write_text(json.dumps(merged, indent=2, ensure_ascii=False), encoding="utf-8")
    print("\n写出", summary_path)


if __name__ == "__main__":
    main()
