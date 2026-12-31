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
| Use item | F |
| Switch item | R |
| Buy / leave (in the Shop) | B or Enter |
| Pause / resume | Esc (or P) |

## Starting at Tower 2
Once a player has reached floor 11, the arrows above Play switch the start between Tower 1 and Tower 2.
A Tower 2 start gives 10 power-up picks ("Pick the rest for me" chooses randomly), the crawler's own weapon,
and `T2_START_COINS` (700) for the Shop. Change `T2_START_PICKS` / `T2_START_COINS` in `game.js` to tune it.

## Gear
Three slots (Helm, Armor, Charm), 10 pieces, 5 tiers: Rusty (base stat) → Iron (stronger stat) → Silver (special ability)
→ Gold (stronger ability) → Ancient (big bonus). Everything is in the `GEAR` list in `game.js`.
Shards are earned by playing (`SHARDS`: floors, bosses, mini-bosses, beating the Leviathan) and by breaking down gear,
and promote gear (`PROMOTE_COST`). Drop chances and tier odds: `GEAR_DROP`, `GEAR_TIER_ODDS`.
A run uses the gear equipped when it started. Boss and mini-boss rewards are paid only once per floor, even if you quit and replay it.

## Creature mastery
Each creature in the Index has Bronze / Silver / Gold tiers from kill counts: `MASTERY_CREATURE_GOALS` in `game.js` (about half a run / 3 runs / 8 runs of that creature), with `MASTERY_GOALS` for bosses and mini-bosses.
Bronze +5%, Silver +10%, Gold +15% damage to that creature, and Gold also cuts its damage to you by 10%.
Reaching a tier pays shards (`MASTERY_SHARDS`: 10 / 25 / 50).

## Coins, chests & the Shop
- Enemies drop coins on the ground. Walk over them to collect. After the last enemy on a floor dies you get 4 seconds to grab the rest.
- Some floors have a chest (heal, Rage, Swiftness or coins) and spike traps that hurt enemies too.
- Mini-bosses appear on Tower 1 floors 4 and 7 and Tower 2 floors 3 and 6. Each leaves a chest.
- After Tower 1 you walk through the Shop. Prices and drops are at the top of the "Coins, chests…" section in `game.js`.
- Items are all in one list (`ITEMS` in `game.js`): `instant` items are used when bought, `bag` items go in the 3-slot bag and are used with the Item button, `passive` items are always on. Set `forSale: false` to keep an item out of the Shop.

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
