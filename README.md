# Dungeon Crawlers

A top-down tower climber for phones. Two towers, 20 floors, a boss on every floor.

- **Tower 1** (Floors 1–10): stone tower, twin bosses on Floor 10.
- **Tower 2: The Sunken Spire** (Floors 11–20): an underwater tower with sea creatures, ten ocean bosses, a Pool of Life at the entrance, and the Trident weapon.
No ads, no login, no libraries — plain HTML, CSS and JavaScript.

## Play locally
Open `index.html` in any browser.

## Publish on GitHub Pages
1. Create a new public repository on GitHub (e.g. `dungeon-crawlers`).
2. Upload `index.html`, `style.css` and `game.js` to the root of the repository.
3. Go to **Settings → Pages**, set **Source** to "Deploy from a branch", branch `main`, folder `/ (root)`, and save.
4. After a minute your game is live at `https://<your-username>.github.io/dungeon-crawlers/`.

## Install & offline
After the first visit the game keeps a copy on the device (`sw.js`), so it opens with no signal.
- **Android / computer (Chrome, Edge):** tap **Install app** on the main menu.
- **iPhone / iPad (Safari):** tap Share → **Add to Home Screen**.

When releasing a new version, change `CACHE_VERSION` in `sw.js` (e.g. `dc-2.3.1`) so installed copies update.

## Controls

### Phone
- **Move:** drag anywhere on the left side (the stick follows your thumb).
- **Attack:** hold the big button to keep attacking — it auto-aims at the closest enemy.
- **Abilities:** the two round buttons are your crawler ability and your weapon ability.
- **Pause:** top-right button.
- **Left-handed:** Customize Crawler → Controls, or from the pause menu.

### Keyboard
On a computer, key hints appear next to the buttons.

| Action | Keys |
|---|---|
| Move | W A S D or arrow keys |
| Attack (hold to repeat) | Space (or J) |
| Crawler ability | Q (or K) |
| Weapon ability | E (or L) |
| Pick a power-up card | 1, 2, 3 |
| Pause / resume | Esc (or P) |

## Crawlers
Knight (free), Archer (reach Floor 2), Rogue (reach Floor 3), Mage (reach Floor 5), Storm (reach Floor 7). Unlocks are saved in the browser.

## Versions
The current version shows on the main menu, with a **Patch notes** button in the top-right corner.
Big updates bump the middle number (2.0.0 → 2.1.0); small updates bump the last number (2.0.0 → 2.0.1). The first number only changes for huge updates, when the owner says so. Every push to GitHub counts as one update.
To add a release, put a new entry at the top of `PATCH_NOTES` in `game.js`.

## Tuning
All numbers live near the top of `game.js`:
- `CHARACTERS` — crawlers (speed, damage, abilities, unlock floor)
- `WEAPONS` — weapon stats and specials; `WEAPON_POWERS`, `WEAPON_LV2_MUL`, `POWER_EVERY` for weapon upgrades
- `PERKS` — power-ups; `RAINBOW_CHANCE` for the rare double-upgrade card
- `ENEMY`, `BOSSES`, `TWINS`, `BOSSES2` — enemies and bosses (Tower 1 and Tower 2)
- `REGEN_EVERY`, `REGEN_AMT`, `CLEAR_HEAL` — healing
