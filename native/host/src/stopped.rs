// SPDX-License-Identifier: GPL-3.0-only
//! What the player is told after the app was closed by a fault. Only Android keeps a record of that.

/// All that the app leaves in the system's record: which version was running.
pub fn marker(version: &str) -> String {
    format!("mdc/{version}")
}

/// The line for the record of the last end, as `Stopped.java` gives it: reason, time of the end and time of the device's last
/// start, each followed by a zero byte, then the marker of the version that ended. None for an end that was no fault, that
/// was another version's, or that an earlier start may have told of already.
pub fn line(version: &str, record: &[u8]) -> Option<String> {
    let mut parts = record.splitn(4, |b| *b == 0);
    let mut number = || std::str::from_utf8(parts.next()?).ok()?.parse::<i64>().ok();
    let (reason, ended, started) = (number()?, number()?, number()?);
    if parts.next()? != marker(version).as_bytes() || ended < started {
        return None;
    }
    // The numbers of Android's `ApplicationExitInfo`.
    match reason {
        // REASON_CRASH and REASON_CRASH_NATIVE.
        4 | 5 => Some(format!("The app closed by itself last time. Error code: {version}/A/CRASH")),
        // REASON_ANR.
        6 => Some(format!("The app stopped responding last time and was closed. Error code: {version}/A/FROZE")),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn told(reason: i32, ended: i64, marker: &str) -> Option<String> {
        line("0.72", format!("{reason}\0{ended}\x001000\0{marker}").as_bytes())
    }

    #[test]
    fn only_a_fault_is_told() {
        let crash = "The app closed by itself last time. Error code: 0.72/A/CRASH";
        let froze = "The app stopped responding last time and was closed. Error code: 0.72/A/FROZE";
        for reason in -1..100 {
            let words = match reason {
                4 | 5 => Some(crash),
                6 => Some(froze),
                _ => None,
            };
            assert_eq!(told(reason, 2000, &marker("0.72")).as_deref(), words, "{reason}");
        }
    }

    #[test]
    fn only_this_version_is_told_of() {
        for left in ["", "0.72", "mdc/", "mdc/0.71", "mdc/0.72-dev1", "mdc/0.72\0", "something else"] {
            assert_eq!(told(5, 2000, left), None, "{left}");
        }
    }

    #[test]
    fn an_end_before_the_device_started_is_not_told() {
        assert_eq!(told(5, 999, "mdc/0.72"), None);
        assert!(told(5, 1000, "mdc/0.72").is_some());
    }

    #[test]
    fn a_record_that_cannot_be_read_is_silent() {
        for record in [&b""[..], b"5", b"5\x002000\x001000", b"x\x002000\x001000\0mdc/0.72", b"\xff\0\0\0mdc/0.72"] {
            assert_eq!(line("0.72", record), None);
        }
    }
}
