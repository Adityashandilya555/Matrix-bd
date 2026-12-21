"""Rupee amounts people type into forms.

Nothing recorded here is really below ₹1,000 (the smallest genuine amount in
production was a ₹3,837 CAM charge), so a smaller one was typed in lakhs: 2.40
for 2,40,000. ``MoneyInput.jsx`` applies the same rule in the forms; keep the two
in step.
"""
from __future__ import annotations

from typing import Annotated

from pydantic import AfterValidator

MIN_RUPEES = 1000


def check_rupees(value: float) -> float:
    """Return the amount if it is 0 or at least ₹1,000, else raise ValueError."""
    if value != 0 and not value >= MIN_RUPEES:
        raise ValueError(f"₹{value:g} is too small. Type the full amount in rupees, like 240000 (not 2.40).")
    return value


# For request models only: rows saved before this check must still be readable.
Rupees = Annotated[float, AfterValidator(check_rupees)]
