//! A glass drawing budget belongs to the application. Each part measures its own draws.
use crate::optics::{
    GLASS_QUALITY_BALANCED, GLASS_QUALITY_ECONOMY, GLASS_QUALITY_FAST, GLASS_QUALITY_HEADROOM,
    GLASS_QUALITY_SLOW,
};
use std::time::Duration;

/// Resolution of the optical picture. Layout, input, text and the blur radius stay in logical pixels.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Quality {
    #[default]
    Full,
    Balanced,
    Economy,
}

impl Quality {
    /// Linear sampling density relative to the screen.
    pub fn density(self) -> f32 {
        match self {
            Self::Full => 1.,
            Self::Balanced => GLASS_QUALITY_BALANCED,
            Self::Economy => GLASS_QUALITY_ECONOMY,
        }
    }
}

/// Application policy for glass. The default renders at screen resolution, without sampling a clock.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Performance {
    /// Fixed resolution, or upper limit when adaptation is enabled.
    pub quality: Quality,
    pub adaptive: bool,
    /// Elapsed time per CPU draw, excluding upload and presentation. Zero disables adaptation.
    pub budget: Duration,
}
impl Default for Performance {
    fn default() -> Self {
        Self {
            quality: Quality::Full,
            adaptive: false,
            budget: Duration::from_millis(8),
        }
    }
}

#[derive(Default)]
pub(crate) struct Tuning {
    policy: Performance,
    quality: Quality,
    slow: u16,
    fast: u16,
}

impl Tuning {
    pub(crate) fn begin(&mut self, policy: Performance) -> Quality {
        if policy != self.policy {
            *self = Self {
                policy,
                quality: policy.quality,
                ..Self::default()
            };
        }
        self.quality
    }
    pub(crate) fn sampling(&self) -> bool {
        self.policy.adaptive && !self.policy.budget.is_zero()
    }
    pub(crate) fn record(&mut self, elapsed: Duration) {
        if !self.sampling() || elapsed.is_zero() {
            return;
        }
        let headroom = self.policy.budget.mul_f32(GLASS_QUALITY_HEADROOM);
        self.slow = if elapsed > self.policy.budget {
            self.slow + 1
        } else {
            0
        };
        self.fast = if elapsed < headroom { self.fast + 1 } else { 0 };
        if self.slow >= GLASS_QUALITY_SLOW as u16 {
            self.slow = 0;
            self.quality = match self.quality {
                Quality::Full => Quality::Balanced,
                Quality::Balanced | Quality::Economy => Quality::Economy,
            };
        } else if self.fast >= GLASS_QUALITY_FAST as u16 {
            self.fast = 0;
            if self.quality != self.policy.quality {
                self.quality = match self.quality {
                    Quality::Economy => Quality::Balanced,
                    Quality::Balanced | Quality::Full => Quality::Full,
                };
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Quality::*;

    #[test]
    fn only_consecutive_draws_change_one_level_at_a_time() {
        let auto = Performance {
            adaptive: true,
            ..Performance::default()
        };
        let mut tuning = Tuning::default();
        let mut draws = |count, millis| {
            for _ in 0..count {
                tuning.begin(auto);
                tuning.record(Duration::from_millis(millis));
            }
            tuning.begin(auto)
        };
        assert_eq!(draws(2, 9), Full);
        assert_eq!(draws(1, 8), Full);
        assert_eq!(draws(2, 9), Full);
        assert_eq!(draws(1, 0), Full);
        assert_eq!(draws(1, 9), Balanced);
        assert_eq!(draws(3, 9), Economy);
        assert_eq!(draws(44, 5), Economy);
        assert_eq!(draws(1, 6), Economy);
        assert_eq!(draws(44, 5), Economy);
        assert_eq!(draws(1, 5), Balanced);
        assert_eq!(draws(45, 5), Full);
    }

    #[test]
    fn changing_the_policy_resets_history_and_preserves_the_ceiling() {
        let mut tuning = Tuning::default();
        let fixed = Performance {
            quality: Balanced,
            ..Performance::default()
        };
        let auto = Performance {
            adaptive: true,
            ..fixed
        };
        let zero = Performance {
            budget: Duration::ZERO,
            ..auto
        };
        for policy in [fixed, zero] {
            assert_eq!(tuning.begin(policy), Balanced);
            assert!(!tuning.sampling());
            for _ in 0..4 {
                tuning.record(Duration::from_millis(12));
            }
            assert_eq!(tuning.begin(policy), Balanced);
        }
        assert_eq!(tuning.begin(auto), Balanced);
        for _ in 0..90 {
            tuning.record(Duration::from_millis(2));
        }
        assert_eq!(tuning.begin(auto), Balanced);
        for _ in 0..3 {
            tuning.record(Duration::from_millis(12));
        }
        assert_eq!(tuning.begin(auto), Economy);
        assert_eq!(tuning.begin(fixed), Balanced);
        assert_eq!(tuning.begin(Performance::default()), Full);
    }
}
