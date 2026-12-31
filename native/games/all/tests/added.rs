// SPDX-License-Identifier: GPL-3.0-only
//! What the games say that their pages do by themselves.

use shared::added::Needs;
use std::collections::HashSet;

#[test]
fn what_games_add_is_said_in_full() {
    let (mut unread, mut partly) = (0, 0);
    for module in games::all() {
        let Some(reviewed) = games::added(module) else {
            unread += 1;
            continue;
        };
        partly += usize::from(!reviewed.all);
        let (mut keys, mut panels) = (HashSet::new(), HashSet::new());
        for added in reviewed.list {
            let at = format!("{} {}", module.game.id, added.key);
            assert!(keys.insert(added.key), "{at}: the key is used twice");
            if let Needs::Panel(id) | Needs::VerifiedPanel(id) = added.needs {
                assert!(panels.insert(id), "{at}: the panel is described twice");
            }
            assert!([added.key, added.label, added.what, added.when].iter().all(|text| !text.is_empty()), "{at}");
            assert!(added.what.chars().count() <= 160, "{at}: what is too long");
            assert!(added.when.chars().count() <= 24, "{at}: when is too long");
        }
    }
    println!("{unread} games not reviewed, {partly} reviewed in part");
}
