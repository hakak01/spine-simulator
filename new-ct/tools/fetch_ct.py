#!/usr/bin/env python3
"""Get case 0104 without Hugging Face: label from Zenodo, CT from NCI Imaging Data Commons (same TCIA series).

Writes WORKDIR/0104_label.nii.gz and WORKDIR/0104_ct.nii.gz, the names prepare_new_ct.py looks for first.
Needs: pip install -q nibabel numpy scipy pydicom idc-index      Run: python3 new-ct/tools/fetch_ct.py WORKDIR   (1 minute)
"""
import glob, hashlib, io, os, sys, urllib.request, zipfile
import numpy as np
import nibabel as nib
from scipy.ndimage import affine_transform

URL = "https://zenodo.org/api/records/22139643/files/labels.zip/content"
SHA = "13acc7bedd0f740b651abcf4e33ab8638d8a7592dfb567b253cbecb91a77e7ff"      # SHA256SUMS.txt of the Zenodo record
SERIES = "1.3.6.1.4.1.9328.50.4.79914"                                         # spine_series_uid in its manifest.json


class Remote(io.RawIOBase):
    """Reads only the needed bytes of the 1.8 GB zip."""
    def __init__(self):
        self.p, self.n = 0, int(self.get(0, 0)[1].split("/")[1])
    def get(self, a, b):
        r = urllib.request.urlopen(urllib.request.Request(URL, headers={"Range": f"bytes={a}-{b}"}))
        return r.read(), r.headers["Content-Range"]
    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.p
    def seek(self, o, w=0):
        self.p = (0, self.p, self.n)[w] + o
        return self.p
    def readinto(self, b):
        if self.p >= self.n:
            return 0
        d = self.get(self.p, min(self.p + len(b), self.n) - 1)[0]
        b[:len(d)] = d; self.p += len(d)
        return len(d)


def main(work):
    os.makedirs(work, exist_ok=True)
    lf, cf = os.path.join(work, "0104_label.nii.gz"), os.path.join(work, "0104_ct.nii.gz")
    if not os.path.exists(lf):
        d = zipfile.ZipFile(io.BufferedReader(Remote(), 1 << 20)).read("labels/0104_label.nii.gz")
        assert hashlib.sha256(d).hexdigest() == SHA, "label file is not the published one"
        open(lf, "wb").write(d)
    if os.path.exists(cf):
        return
    dcm = os.path.join(work, "dcm")
    if not glob.glob(dcm + "/**/*.dcm", recursive=True):
        from idc_index import IDCClient
        os.makedirs(dcm, exist_ok=True)
        IDCClient().download_dicom_series(seriesInstanceUID=SERIES, downloadDir=dcm, quiet=True, show_progress_bar=False)
    import pydicom
    ds = [pydicom.dcmread(f) for f in glob.glob(dcm + "/**/*.dcm", recursive=True)]
    iop = np.array(ds[0].ImageOrientationPatient, float); r, c = iop[:3], iop[3:]
    ds.sort(key=lambda x: float(np.dot(np.array(x.ImagePositionPatient, float), np.cross(r, c))))
    pos = np.array([np.array(x.ImagePositionPatient, float) for x in ds]); ps = np.array(ds[0].PixelSpacing, float)
    V = np.stack([x.pixel_array.astype(np.float32) * float(x.RescaleSlope) + float(x.RescaleIntercept) for x in ds], -1).transpose(1, 0, 2)
    A = np.eye(4); A[:3, 0], A[:3, 1], A[:3, 2], A[:3, 3] = r * ps[1], c * ps[0], np.diff(pos, axis=0).mean(0), pos[0]
    L = nib.load(lf); M = np.linalg.inv(np.diag([-1, -1, 1, 1.0]) @ A) @ L.affine          # DICOM LPS -> NIfTI RAS -> label grid
    H = affine_transform(V, M[:3, :3], offset=M[:3, 3], output_shape=L.shape, order=1, mode="constant", cval=-1024.0)
    lab = np.asanyarray(L.dataobj); m = (lab > 0) & (lab != 255)
    print("slices %d; labelled bone at or above 200 HU: %.1f%% (67.1%% expected)" % (len(ds), (H[m] >= 200).mean() * 100))
    nib.save(nib.Nifti1Image(np.round(H).astype(np.int16), L.affine), cf)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "/tmp/newct")
