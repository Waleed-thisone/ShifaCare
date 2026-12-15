---
version: alpha
name: ShifaCare-design
description: Minimal, welcoming healthcare design for ShifaCare Family Clinic.
  Adapted from the Notion DESIGN.md analysis (getdesign.md / VoltAgent
  awesome-design-md, MIT) — soft warm surfaces, pastel-tinted cards, gentle
  rounded corners — recolored to a calm clinical teal so it reads as its own
  brand, not a clone. Built with HeroUI v3 + Tailwind v4 (see FRONTEND_PLAN.md).

colors:
  primary: "#0d9488"            # teal-600, main CTA / brand
  primary-pressed: "#0f766e"    # teal-700
  primary-deep: "#115e59"       # teal-800
  primary-soft: "#ccfbf1"       # teal-100, selected states, user chat bubble tint
  on-primary: "#ffffff"
  brand-navy: "#0b2e35"         # deep teal-navy, header band / login hero
  brand-navy-mid: "#134e4a"
  link: "#0f766e"
  # doctor identity colors (consistent everywhere: avatar, chip, calendar)
  doctor-nadia: "#0d9488"       # teal
  doctor-kashif: "#7c3aed"      # violet
  doctor-amna: "#d97706"        # amber
  # pastel card tints (appointment cards, empty states, feature tiles)
  card-tint-mint: "#d9f3e1"
  card-tint-sky: "#dcecfa"
  card-tint-peach: "#ffe8d4"
  card-tint-lavender: "#e6e0f5"
  card-tint-cream: "#f8f5e8"
  card-tint-rose: "#fde0ec"
  canvas: "#ffffff"
  surface: "#f6f7f5"            # warm soft gray-green page background
  surface-soft: "#fafbfa"
  hairline: "#e3e6e1"
  hairline-soft: "#eceee9"
  ink: "#1a2421"
  charcoal: "#33413c"
  slate: "#5b6b65"
  muted: "#93a29b"
  on-dark: "#ffffff"
  on-dark-muted: "#a7c4bc"
  success: "#1aae39"
  warning: "#dd5b00"
  error: "#e03131"
  emergency: "#c81e1e"          # 1122 alert only

typography:
  fontFamily: "Inter, -apple-system, system-ui, sans-serif"
  display:   { fontSize: 28px, fontWeight: 600, lineHeight: 1.2 }
  title:     { fontSize: 20px, fontWeight: 600, lineHeight: 1.3 }
  subtitle:  { fontSize: 16px, fontWeight: 600, lineHeight: 1.4 }
  body:      { fontSize: 15px, fontWeight: 400, lineHeight: 1.55 }
  body-sm:   { fontSize: 14px, fontWeight: 400, lineHeight: 1.5 }
  caption:   { fontSize: 12.5px, fontWeight: 400, lineHeight: 1.45 }
  time:      { fontSize: 15px, fontWeight: 600, fontVariantNumeric: tabular-nums }
  # No heavy 700+ display weights; calm 500/600 hierarchy (Airbnb lesson).

rounded:
  sm: 8px
  md: 12px
  lg: 16px        # cards
  xl: 20px        # chat panel, login card
  full: 9999px    # chips, pills, avatars, composer send button
  # No hard corners on interactive elements; friendly radius everywhere.

spacing:
  base: 4px
  page-padding: 20px desktop / 16px mobile
  card-padding: 16-20px
  section-gap: 24px
  chat-bubble-gap: 10px

shadows:
  card: "0 1px 2px rgba(11,46,53,.05), 0 4px 16px rgba(11,46,53,.05)"
  raised: "0 8px 32px rgba(11,46,53,.12)"
  # Soft, teal-tinted, never harsh black.
---

# ShifaCare Design Guide

## Visual theme
Calm, minimal, welcoming. White cards on a warm soft surface (#f6f7f5),
one teal brand voltage (#0d9488) carrying every primary action, pastel tints
used sparingly for doctor/appointment identity. Generous whitespace over
decoration. A patient who is unwell or anxious should feel the interface is
quiet and trustworthy: no gradients shouting, no dense tables on patient
screens, no red except true errors/emergency.

## Layout
- Patient screen: chat is the hero. Two columns desktop (chat + 360px
  appointments sidebar), tabs on mobile. Max content width 1200px.
- Header: white, hairline bottom border, clinic mark + name left, clinic-date
  chip center/left, user + logout right. Login screen may use brand-navy band.
- Reception: denser is fine (staff tool) but same palette/radius; calendar
  blocks pastel-tinted per doctor with ink text.

## Components (HeroUI v3)
- Buttons: primary = teal pill/rounded-md, white text; secondary = white with
  hairline border, ink text; danger-soft for cancel/reset. Min height 40px
  (44px touch on mobile). Loading spinner replaces label, width locked.
- Cards: white, rounded-lg, hairline border, shadow-card. Appointment cards
  get a 4px left accent or pastel tint header in the doctor color.
- Chips: pill, soft tint background + deep text (BOOKED = mint tint + green
  text; clinic date = primary-soft + primary-deep).
- Inputs: white, rounded-md, hairline border, teal focus ring; labels above,
  caption helper/error below. Composer is a pill-ish rounded-xl container.
- Chat bubbles: assistant = white card with hairline + bot avatar; user =
  primary-soft tint, ink text (not solid teal — calmer, readable). Radius lg
  with one corner sm toward sender. Max width 80%.
- Confirmation card: white, 1.5px teal border, pastel-cream header strip,
  old -> new rows with arrow icon, Confirm primary + Cancel ghost. This card
  is the most important element in the app; give it visual priority.
- Alternative slots: outline pill buttons, hover primary-soft.
- Tables (reception): white card container, hairline row dividers, caption
  headers slate uppercase 11px, status chips.
- Alerts: soft tint backgrounds (mint/sky/peach/rose), ink text, icon left.
  Emergency alert: rose tint + emergency red title + big "Call 1122" button.
- Modals: rounded-xl, raised shadow, scrim rgba(11,46,53,.45).

## Iconography
Lucide, 18-20px, stroke 1.75. HeartPulse (logo), CalendarCheck, Clock,
Stethoscope, MessageCircle, Mic, Send, RefreshCw, Trash2 (reset),
PhoneCall (emergency). Doctor avatars: initials on doctor-color tint.

## Motion
Subtle only: 150-200ms fade/slide on new chat bubbles and cards, skeleton
shimmer on load, spinner for staged loading messages. Respect
prefers-reduced-motion. No bouncing, no parallax.

## Do / Don't
DO: one primary action per view; full dates in words ("Friday 18 December
2026"); large tap targets; pastel tints for identity; whitespace.
DON'T: solid-teal chat bubbles; red for non-errors; dense text walls;
stock-photo heroes; gradients except subtle navy login band; tiny 12px body
text; hiding the clinic date.

## Responsive
375px: single column, tabs Assistant/Appointments, composer sticky bottom,
header compresses (date chip stays visible). 768px+: sidebar appears.
1200px max width centered.

## Agent prompt guide
When building any ShifaCare screen: read FRONTEND_PLAN.md for structure and
this file for look. Use HeroUI v3 components themed with the tokens above.
If a component needs a color not listed, derive a tint of primary or a doctor
color — do not introduce new hues.
