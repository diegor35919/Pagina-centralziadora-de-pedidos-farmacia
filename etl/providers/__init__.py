"""
Scraper implementations for each distributor.
"""

from .gava import GavaScraper
from .global_pharma import GlobalPharmaScraper
from .mediven import MedivenScraper
from .midn import MidnScraper
from .provefarma import ProvefarmaScraper

__all__ = [
    "GavaScraper",
    "GlobalPharmaScraper",
    "MedivenScraper",
    "MidnScraper",
    "ProvefarmaScraper",
]
