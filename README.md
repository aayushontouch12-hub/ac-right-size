# AC Right-Size

**What size AC does your room really need, and what will it cost to run?**

Most people buy an AC with a shop's rule of thumb ("120 sq ft = 1 ton"). That ignores the
things that actually heat a room: a hot roof slab above, a west-facing window, a humid city,
or when the room is used. This free web app does a proper **room-by-room heat-load calculation**,
the same method HVAC engineers use, simplified so anyone can fill it in on a phone in two minutes.

## What it tells you

- **The right AC size** (0.75 – 3 ton) for each room, and how that compares with the shop rule
- **Where the heat comes from:** roof, walls, sun through windows, people, devices, air leaks
- **When the room is hottest:** load at 9 am, 3 pm, 6 pm and 10 pm, in summer and monsoon weather
- **Yearly running cost** and units (kWh), with a 3-star vs. 5-star comparison and payback years
- **What would help most:** curtains, sun-control film, cool-roof paint, roof insulation,
  sealing gaps and a 26 °C setting. Each is recalculated in full and shows the rupees saved, and
  whether a smaller AC would then be enough
- **Whole-home summary** for several rooms, plus a printable report and a share link

Works in feet or metres, for 21 Indian cities (or your own weather data), on phones and desktops.
No sign-up, no server, no tracking. Everything runs in your browser.

## Try it locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Engine tests are at http://localhost:8000/test/.

## How the calculation works (`heatload.js`)

| Heat source | Formula |
|---|---|
| Walls, roof | `U × A × (ΔT + solar excess)`, a simplified CLTD method. The solar excess lags the sun because brick and RCC store heat. |
| Windows | `U × A × ΔT + A × SHGC × sunlight × shading` |
| People | sensible + latent heat per person (ASHRAE activity values) |
| Lights, devices | every watt of electricity becomes heat |
| Air leakage | `1210 × V̇ × ΔT` (sensible) + `2.94×10⁶ × V̇ × Δw` (latent), with Δw from psychrometrics |

- Outdoor humidity comes from dry-bulb and wet-bulb temperatures (ASHRAE psychrometric equations).
- The load is evaluated at 4 times × 2 weather cases. The AC is sized for the **worst case
  during the hours the room is used**, plus a safety margin.
- Above 35 °C outside, a fixed-rating AC delivers less (about 1.5 % per °C), so the size allows for that.
- Running cost = peak load × average-load fraction × hours ÷ ISEER × tariff.

### Limits, stated honestly

- Solar and lag values are typical for Indian latitudes in summer, not hour-by-hour simulation.
- City design temperatures are rounded typical values; IS 7896 / ISHRAE tables are the
  authority, and the app lets you enter your own.
- BEE star bands were revised in 2026; use the ISEER printed on the label of the exact model.
- Intended for homes and small offices, not a replacement for professional HVAC design.

## Validation

`test/heatload.test.js` checks the engine against hand calculations: psychrometric values
against the psychrometric chart, wall/window/people/air-leak terms individually, sizing and
derating, energy and cost, and that every suggested improvement really reduces the load.
It also checks a reference case: a 12 m² top-floor bedroom in Delhi comes out at 1.5 ton and the
same room on a middle floor at about 1 ton, which matches common installer practice.

**Next step for real-world validation:** measure a few real rooms (AC size installed, whether
it keeps up on the hottest days, and the electricity meter reading) and compare them with the
app's predictions.

## Put it online free (GitHub Pages)

1. Create a public GitHub repository and upload these files (or push with git).
2. **Settings → Pages → Deploy from a branch → `main` / root.**
3. It goes live at `https://<your-username>.github.io/<repo-name>/`.
