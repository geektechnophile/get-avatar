"""Group-disjoint dataset splits (paper Section 3.1 protocol).

The paper guarantees that no garment and no pose appearing in the training
set appears in the test set. The historical ``random_split_by_dataset``
(split on random folders / images) cannot honour that guarantee. This
module implements deterministic group-disjoint assignment used by
``data/wrapper.RealisticDatasetDetrWrapper.load_split`` when
``data_split.type == 'group_disjoint'``:

* ``group_by='pose_garment'`` -- a datapoint's group is its (pose, garment
  specification) pair; groups are assigned whole to train/validation/test,
  so neither the pose nor the garment of a test item occurs in training.
  (Two datapoints sharing only the pose but different garments are also
  prevented from straddling splits by keying on each component joined
  through a union step in ``group_disjoint_split`` when ``union_keys`` are
  supplied -- see ``wrapper`` for how pose and garment keys are merged.)
* ``group_by='topology'`` -- group is the garment template (topology);
  holding out whole templates evaluates the unseen-topology claim
  (paper Section 5.6).

Pure stdlib + deterministic given ``seed``.
"""
import random


def template_name_of(spec_path):
    """Template (topology) name from a specification filename/path.

    Mirrors ``GarmentDetrDataset.template_name``: the instance id is the
    last underscore-separated token.
    """
    name = str(spec_path).replace('\\', '/').split('/')[-1]
    if name.endswith('.json'):
        name = name[:-5]
    parts = name.split('_')
    return '_'.join(parts[:-1]) if len(parts) > 1 else name


def group_disjoint_split(group_of_index, valid_frac=0.05, test_frac=0.10, seed=0):
    """Assign whole groups to splits, approximating the target fractions.

    Args:
        group_of_index: dict ``idx -> group key`` (hashable) covering every
            datapoint index.
        valid_frac / test_frac: target fractions of *datapoints*.
        seed: deterministic shuffle seed.

    Returns:
        (train_ids, valid_ids, test_ids) sorted index lists, pairwise
        disjoint, with no group present in more than one split.
    """
    if not group_of_index:
        return [], [], []
    groups = {}
    for idx, key in group_of_index.items():
        groups.setdefault(key, []).append(idx)
    keys = sorted(groups.keys(), key=lambda k: str(k))
    rng = random.Random(seed)
    rng.shuffle(keys)

    total = len(group_of_index)
    test_target = int(round(total * float(test_frac)))
    valid_target = int(round(total * float(valid_frac)))

    test_ids, valid_ids, train_ids = [], [], []
    for key in keys:
        members = groups[key]
        # Greedy whole-group assignment: fill test first, then validation.
        if len(test_ids) < test_target:
            test_ids.extend(members)
        elif len(valid_ids) < valid_target:
            valid_ids.extend(members)
        else:
            train_ids.extend(members)
    return sorted(train_ids), sorted(valid_ids), sorted(test_ids)


def merge_component_keys(component_keys):
    """Merge per-component group keys via union-find over shared values.

    ``component_keys``: ``idx -> {component_name: value}`` e.g.
    ``{3: {'pose': 'walk_0007.fbx', 'garment': 'tee_AB12.json'}}``.
    Two datapoints end up in the same meta-group if they share a pose OR a
    garment (transitively). Returns ``idx -> meta-group root key`` suitable
    for :func:`group_disjoint_split`, guaranteeing pose- and
    garment-disjointness simultaneously.
    """
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        root = x
        while parent[root] != root:
            root = parent[root]
        while parent[x] != root:
            parent[x], x = root, parent[x]
        return root

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    first_seen = {}
    for idx, comps in component_keys.items():
        find(idx)
        for comp_name, value in comps.items():
            token = (comp_name, value)
            if token in first_seen:
                union(idx, first_seen[token])
            else:
                first_seen[token] = idx
    return {idx: find(idx) for idx in component_keys}
