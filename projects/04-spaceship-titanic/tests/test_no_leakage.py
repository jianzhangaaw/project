"""P1-2 / P1-3 的数据流回归测试（不依赖 pytest，直接 python 运行）。

判据：
1. 组聚合特征只统计 fit 时传入的训练折；验证折自身的值不参与统计。
2. 修改验证折的消费金额不改变其组特征（说明 transform 没有回看验证折）。
3. 训练折没见过的组用训练折全局均值填充，而不是用验证折数据现场聚合。
4. StratifiedGroupKFold 下同一个组不会同时出现在训练折与验证折。
5. 缓存指纹随 no_tuning / seed / 切分方式变化。
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from run_nested_cv import GroupAggregateFeatures, fingerprint, outer_splits  # noqa: E402


def frame(groups, spends):
    n = len(groups)
    return pd.DataFrame({
        "PassengerId": [f"{g}_{i}" for i, g in enumerate(groups)],
        "Group": groups,
        "MemberNum": list(range(n)),
        "Deck": ["A"] * n,
        "CabinNum": [100.0 + i for i in range(n)],
        "Side": ["S"] * n,
        "HomePlanet": ["Earth"] * n,
        "CryoSleep": [False] * n,
        "Age": [20.0 + i for i in range(n)],
        "RoomService": [0.0] * n,
        "FoodCourt": [0.0] * n,
        "ShoppingMall": [0.0] * n,
        "Spa": [0.0] * n,
        "VRDeck": [0.0] * n,
        "TotalSpend": spends,
        "NoSpend": [0] * n,
        "LuxurySpend": [0.0] * n,
        "BasicSpend": [0.0] * n,
        "SpendTypes": [1] * n,
        "IsChild": [0.0] * n,
    })


def test_group_stats_only_from_fit_data():
    train = frame([1, 1], [10.0, 20.0])
    valid = frame([1], [1000.0])
    transformer = GroupAggregateFeatures().fit(train)
    out = transformer.transform(valid)
    # 训练折组 1 的消费和是 30；验证行的 1000 不能进入统计
    assert out["GroupSpendSum"].iloc[0] == np.log1p(30.0), out["GroupSpendSum"].tolist()
    print("PASS 组统计量只来自训练折")


def test_transform_is_invariant_to_validation_values():
    train = frame([1, 1, 2], [10.0, 20.0, 5.0])
    transformer = GroupAggregateFeatures().fit(train)
    valid_a = frame([1, 2], [100.0, 200.0])
    valid_b = frame([1, 2], [999.0, 1.0])
    out_a = transformer.transform(valid_a)
    out_b = transformer.transform(valid_b)
    cols = ["GroupSpendSum", "GroupAgeMean", "CabinNumGroupMedian", "GroupSize"]
    assert (out_a[cols].to_numpy() == out_b[cols].to_numpy()).all()
    print("PASS 验证折数值变化不影响组特征")


def test_unseen_group_uses_training_global_mean():
    train = frame([1, 1], [10.0, 20.0])
    valid = frame([99], [12345.0])
    transformer = GroupAggregateFeatures().fit(train)
    out = transformer.transform(valid)
    expected = np.log1p(float(transformer.group_stats_["GroupSpendSum"].mean()))
    assert abs(out["GroupSpendSum"].iloc[0] - expected) < 1e-9
    print("PASS 未见组使用训练折全局均值")


def test_group_kfold_keeps_groups_whole():
    rng = np.random.RandomState(0)
    groups = np.repeat(np.arange(40), 3)
    y = rng.randint(0, 2, size=len(groups))
    X = pd.DataFrame({"Group": groups})
    for tr, va in outer_splits("group", X, y, 42, 5):
        assert not set(groups[tr]) & set(groups[va]), "同组样本跨折"
    print("PASS 分组切分不跨折")


def test_fingerprint_changes_with_experiment_settings():
    base = fingerprint("knn", "group", 42, 5, False)
    assert base == fingerprint("knn", "group", 42, 5, False)
    assert base != fingerprint("knn", "random", 42, 5, False)
    assert base != fingerprint("knn", "group", 43, 5, False)
    assert base != fingerprint("knn", "group", 42, 5, True)
    print("PASS 缓存指纹随切分/种子/no_tuning 变化")


if __name__ == "__main__":
    test_group_stats_only_from_fit_data()
    test_transform_is_invariant_to_validation_values()
    test_unseen_group_uses_training_global_mean()
    test_group_kfold_keeps_groups_whole()
    test_fingerprint_changes_with_experiment_settings()
    print("全部通过")
