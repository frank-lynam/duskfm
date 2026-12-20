"""duskfm: endless lo-fi to synthwave, synthesized on the spot.

The engine is JavaScript (duskfm/web/): it plays in any browser from one self-contained page (`page()`), and under
Node.js for the command line and other programs (`Station`). This package is the host, standard library only."""

__version__ = "2026.12.20.1"

from .host import Station, app_files, info, page  # noqa: E402

__all__ = ["Station", "app_files", "info", "page", "__version__"]
