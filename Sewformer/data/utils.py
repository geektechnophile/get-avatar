from scipy.spatial.transform import Rotation as R
import numpy as np
from math import degrees

def euler_deg_to_axis_angle_rad(pose_deg):
    """body_info poses are per-joint Euler angles in DEGREES (xyz, as in
    euler_angle_to_rot_6d). Paper SMPL GT is axis-angle in RADIANS:
    convert through the same rotation matrices -> rotvec (24x3)."""
    arr = np.asarray(pose_deg, dtype=np.float64).reshape(-1, 3)
    return R.from_euler('xyz', arr, degrees=True).as_rotvec().astype(np.float32)


def euler_angle_to_rot_6d(pose_angle):
    rot_mat = R.from_euler('xyz', pose_angle, degrees=True)
    rot_mat = rot_mat.as_matrix()
    return rot_mat[:, :2].reshape(-1)