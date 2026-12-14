# Audio parts

Read this before you show a waveform or an audio player.

The template registry has `Waveform`, `LiveWaveform`, and `AudioPlayer` in
`core/ui/registry/audio/`. They use unchanged audiocn logic from `vendor/audiocn/`
and coss controls. `Waveform` takes levels, a position, and optional marks.
`LiveWaveform` takes a level callback or a frame source and uses the source's
history for its first paint. It stops continuous painting when paused or off
screen, but paints once when the theme changes. It reduces painting to four
updates per second when the device requests reduced motion. `AudioPlayer` is controlled. Its
owner supplies playback, seeking, and milliseconds. It opens no microphone
and creates no media element. Its slider exposes seconds to screen readers.
Set `timeLabel` to replace the visible time with a React node. The slider still tells screen readers the audio time in seconds from 0. When `timeLabel` uses a different scale, put the scale in `label`, for example `label="Recording audio time"`.
At 390 px, the time label has about 80 px beside the slider. A longer `timeLabel` wraps to a second line.
`Waveform` and `LiveWaveform` keep `min-w-0` but do not grow as flex items
by default. In a flex row that needs the waveform to fill the remaining space,
add `className="flex-1"` at the call site.
A waveform draws at most one bar for each 4 px of width, so bars stay separate at 390 px.
The live waveform draws the newest samples, one per bar at 50 ms per sample.
Its time window is the bar count times 50 ms, up to five seconds.
When a slow frame skips samples, the live waveform repeats the last level. It never draws a zero that the source did not give.
An empty waveform shows a 1 px border-color baseline.
An unavailable player shows only the border-color baseline and the text 'Audio unavailable'.
It has no seek slider and no time readout. Use the audiocn player hook in an audio Service
or an approved registry integration when the app needs media playback.
