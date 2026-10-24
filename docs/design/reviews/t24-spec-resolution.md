**Spec resolution: zero outstanding findings; worst: none. Original P1 remains cleared.**

The test-only correction uses the existing free-port fixture for contenders while retaining the original installation’s locked data directory. The occupied-port assertion remains separate, and both independent fixtures are disposed in `finally`. The four affected native/foreground cases pass **4/4 across two workers**. No production behavior changed.

The authorized Intel prerequisite and README changes make no compatibility-success claim. No additional missing, partial, wrongly implemented, or unasked behavior found.

**Evidence limits:** The sole whole run remains **failed: 499 passed, 2 skipped, 1 failed**. Its underlying port error/actor was not retained. The separate actual cache regression passes **1/1**, including five cold MISS and five fresh-install HIT tasks with Owner journeys; it does not convert the whole run into a pass.

The first Intel run failed before archive creation or probes. Corrected Intel execution and the extracted current-arm64 milestone remain pending. Both earlier installation causes remain unknown; invalid fault attempts remain invalid. H5 logout/reboot and Owner acceptance remain separate.

Verified prompt/log hashes, unchanged live #33/#1 bodies/comments, closed blocker #10, clean HEAD `552e758639622f9c2e59a7679cfcc4119313181e`, and **605/605** matching content hashes. Diff whitespace checks pass. No mutations or runtime checks performed.
