"""Stage only backend sources for the SAM Python builder."""
from pathlib import Path
import shutil

root = Path(__file__).resolve().parent.parent
target = root / "infrastructure" / ".build"
target.mkdir(parents=True, exist_ok=True)
package = target / "backend"
package.mkdir(exist_ok=True)
for source in (root / "backend").glob("*.py"):
    shutil.copy2(source, package / source.name)
shutil.copy2(root / "backend" / "requirements.txt", target / "requirements.txt")
print(f"Prepared {target}")
