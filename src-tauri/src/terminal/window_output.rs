use super::scan::ScanEvent;
use serde::Serialize;
use std::collections::VecDeque;
use std::time::{Duration, Instant};

const RETAIN_FOR: Duration = Duration::from_secs(60);
const MAX_BYTES: usize = 1024 * 1024;
const MAX_BATCHES: usize = 512;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct PtyOutput {
    pub id: String,
    pub events: Vec<ScanEvent>,
    pub input_epoch: u64,
    pub sequence: u64,
}

struct Journal {
    deadline: Instant,
    bytes: usize,
    batches: VecDeque<(usize, PtyOutput)>,
}

/// Retain output only while a window is preparing to receive this terminal.
#[derive(Default)]
pub(super) struct WindowOutput {
    sequence: u64,
    journal: Option<Journal>,
}

impl WindowOutput {
    pub fn begin(&mut self, now: Instant) -> u64 {
        if self
            .journal
            .as_ref()
            .is_none_or(|journal| now >= journal.deadline)
        {
            self.journal = Some(Journal {
                deadline: now + RETAIN_FOR,
                bytes: 0,
                batches: VecDeque::new(),
            });
        }
        self.sequence
    }

    pub fn batch(
        &mut self,
        id: String,
        events: Vec<ScanEvent>,
        input_epoch: u64,
        now: Instant,
    ) -> PtyOutput {
        self.sequence += 1;
        let output = PtyOutput {
            id,
            events,
            input_epoch,
            sequence: self.sequence,
        };
        let Some(journal) = &mut self.journal else {
            return output;
        };
        if now >= journal.deadline {
            self.journal = None;
            return output;
        }
        let bytes = output.events.iter().map(|event| match event {
            ScanEvent::Data { text } => text.len(),
            ScanEvent::Osc { code, payload, raw } => code.len() + payload.len() + raw.len(),
            ScanEvent::AltEnter { raw } | ScanEvent::AltExit { raw } => raw.len(),
        } + 96).sum::<usize>();
        if bytes > MAX_BYTES {
            journal.bytes = 0;
            journal.batches.clear();
            return output;
        }
        while journal.bytes + bytes > MAX_BYTES || journal.batches.len() >= MAX_BATCHES {
            if let Some((removed, _)) = journal.batches.pop_front() {
                journal.bytes -= removed;
            }
        }
        journal.batches.push_back((bytes, output.clone()));
        journal.bytes += bytes;
        output
    }

    pub fn after(&self, sequence: u64, now: Instant) -> Result<(usize, Vec<PtyOutput>), String> {
        let journal = self
            .journal
            .as_ref()
            .filter(|journal| now < journal.deadline);
        let Some(journal) = journal else {
            return Err("Terminal output transfer expired".into());
        };
        let first = journal
            .batches
            .front()
            .map_or(self.sequence + 1, |(_, output)| output.sequence);
        if sequence > self.sequence || sequence.saturating_add(1) < first {
            return Err("Terminal output changed too quickly during the move".into());
        }
        let tail = journal
            .batches
            .iter()
            .filter(|(_, output)| output.sequence > sequence);
        Ok((
            tail.clone().map(|(bytes, _)| *bytes).sum(),
            tail.map(|(_, output)| output.clone()).collect(),
        ))
    }

    pub fn finish(&mut self) {
        self.journal = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retains_an_ordered_suffix_for_a_move_without_replaying_the_snapshot() {
        let mut output = WindowOutput::default();
        let now = Instant::now();
        let batch = |text: &str| {
            vec![ScanEvent::Data {
                text: text.to_owned(),
            }]
        };
        output.batch("session".into(), batch("before move"), 2, now);
        assert_eq!(output.begin(now), 1);
        output.batch("session".into(), batch("already in snapshot"), 2, now);
        output.batch("session".into(), batch("while moving"), 2, now);
        output.batch("session".into(), batch("after snapshot"), 2, now);
        let (_, tail) = output.after(2, now).unwrap();
        assert_eq!(
            tail.iter()
                .map(|output| output.sequence)
                .collect::<Vec<_>>(),
            [3, 4]
        );
        assert!(output.after(0, now).is_err());
        assert!(output.after(5, now).is_err());
        assert!(output.after(2, now + RETAIN_FOR).is_err());
        output.finish();
        assert!(output.after(4, now).is_err());
    }

    #[test]
    fn refuses_to_transfer_when_the_buffer_can_no_longer_replay_the_gap() {
        let mut output = WindowOutput::default();
        let now = Instant::now();
        output.begin(now);
        for _ in 0..=MAX_BATCHES {
            output.batch(
                "session".into(),
                vec![ScanEvent::Data { text: "x".into() }],
                0,
                now,
            );
        }
        assert!(output.after(0, now).is_err());
        assert_eq!(output.after(1, now).unwrap().1.len(), MAX_BATCHES);
    }
}
