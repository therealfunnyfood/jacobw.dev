"""Build the public one-page resume PDF (Jacob_Wynhof_Resume.pdf) from job-search's resume markdown.

Usage: python tools/resume/build_public_resume.py <resume-YYYY-MM.md> [--profile data/profile.json] [--out Jacob_Wynhof_Resume.pdf]

Steps: strip phone + ZIP -> render HTML with the copied build_resume.py -> headless Edge
(below-normal priority, no window) -> guard (1 page, no phone/ZIP) -> drift check (warning only).
Stdlib only. Exits non-zero if the guard fails.
"""
import argparse, json, os, re, shutil, subprocess, sys, tempfile, zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
EDGES = [r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
         r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"]
PHONE = re.compile(r"(?<!\d)(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]\d{4}(?!\d)|(?<!\d)\d{10}(?!\d)")
ZIP = re.compile(r"(?<![\d-])\d{5}(?:-\d{4})?(?![\d-])")


def strip_private(md):
    md = PHONE.sub("", md)
    md = re.sub(r"(,\s*[A-Z]{2})\s+\d{5}(?:-\d{4})?\b", r"\1", md)  # "Orlando, FL 32828" -> "Orlando, FL"
    md = re.sub(r"\|[ \t]*\|", "|", md)                                 # empty field left by phone
    return re.sub(r"[ \t]+$", "", md, flags=re.M)


def pdf_pages(data):
    return len(re.findall(rb"/Type\s*/Page(?![s\w])", data))


def pdf_text(pdf):
    """PDF text via pdftotext (Poppler); None if it is missing or fails."""
    exe = shutil.which("pdftotext")
    if not exe:
        return None
    r = subprocess.run([exe, "-layout", "-enc", "UTF-8", str(pdf), "-"], capture_output=True)
    return r.stdout.decode("utf-8", "replace") if r.returncode == 0 else None


def guard(pdf, html_path):
    ok, notes = True, []
    n = pdf_pages(Path(pdf).read_bytes())
    notes.append(f"pages: {n}")
    if n != 1:
        ok = False
    txt = pdf_text(pdf)
    if txt is None:
        return False, notes + ["pdftotext not available: cannot verify the PDF text, failing closed"]
    notes.append("text source: PDF text (pdftotext)")
    for name, rx in (("phone", PHONE), ("zip", ZIP)):
        m = rx.search(txt)
        notes.append(f"{name} pattern: " + (f"FOUND '{m.group(0)}'" if m else "none"))
        if m:
            ok = False
    if "\u2022" not in txt:
        notes.append("bullets: no literal bullet found"); ok = False
    return ok, notes


MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]


def _month(v):
    m = re.fullmatch(r"(\d{4})-(\d{2})", v or "")
    return f"{MONTHS[int(m.group(2)) - 1]} {m.group(1)}" if m else v


def drift(profile, md):
    """Employer, title, date and school facts from the site's data/profile.json that the .md lacks."""
    p = json.loads(Path(profile).read_text(encoding="utf-8"))
    facts = []
    for e in p.get("experience", []):
        facts += [("employer", e.get("org")), ("title", e.get("role")),
                  ("start", _month(e.get("start"))), ("end", _month(e.get("end")))]
    for e in p.get("education", []):
        facts += [("school", e.get("school")), ("credential", e.get("credential"))]
    norm = lambda s: re.sub(r"\s+", " ", s.lower())
    nm = norm(md)
    return [f"{k}: {v}" for k, v in facts if v and norm(v) not in nm]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("md"); ap.add_argument("--profile", default=str(ROOT / "data" / "profile.json")); ap.add_argument("--out", default=str(ROOT / "Jacob_Wynhof_Resume.pdf"))
    a = ap.parse_args()
    out = Path(a.out).resolve()
    tmp = Path(tempfile.gettempdir()).resolve()
    if not any(out.is_relative_to(d) for d in (ROOT, tmp)):
        sys.exit(f"--out must be inside the repo ({ROOT}) or the temp dir ({tmp}): {out}")
    a.out = str(out)
    edge = next((e for e in EDGES if os.path.exists(e)), None)
    if not edge:
        sys.exit("Edge not found (msedge.exe)")
    md = Path(a.md).read_text(encoding="utf-8")
    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        pub = td / "resume-public.md"; pub.write_text(strip_private(md), encoding="utf-8")
        html_path = td / "resume.html"
        subprocess.run([sys.executable, "-I", str(HERE / "build_resume.py"), str(pub), str(html_path), str(td / "resume.docx")], check=True)
        pdf = td / "out.pdf"
        flags = 0x00004000 | 0x08000000  # BELOW_NORMAL_PRIORITY_CLASS | CREATE_NO_WINDOW
        subprocess.run([edge, "--headless", "--disable-gpu", "--no-pdf-header-footer", f"--user-data-dir={td / 'profile'}",
                        f"--print-to-pdf={pdf}", html_path.as_uri()], creationflags=flags, check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120)
        if not pdf.exists():
            sys.exit("Edge produced no PDF")
        ok, notes = guard(pdf, html_path)
        print("\n".join("guard: " + n for n in notes))
        if not ok:
            sys.exit("GUARD FAILED - output not written")
        shutil.copyfile(pdf, a.out)
        print("wrote", a.out)
        if Path(a.profile).exists():
            d = drift(a.profile, md)
            print("drift: " + ("none" if not d else f"{len(d)} profile fact(s) not in the .md (warning only):"))
            for x in d: print("  -", x)
        else:
            print(f"drift: skipped ({a.profile} not found)")


if __name__ == "__main__":
    main()
