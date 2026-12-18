"""Where the OpenAPI contract and the Mac app's JSON fixtures live (B178).

Kept apart from the contract's builder, which imports every route, so the gate rules can
name these files without loading the app.
"""

from pathlib import Path

SCHEMA_OUTPUT = Path("web/src/api/openapi.json")
# The Mac app's JSON fixtures; the daemon's tests check them against the contract.
SWIFT_FIXTURES = Path("apple/Tests/NestKitTests/Fixtures")
