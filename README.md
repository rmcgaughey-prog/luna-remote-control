# LUNA Remote Control
**By R-McG · v1.9.0**

Control LUNA from your phone or tablet!!! Control LUNA’s transport, punch in, manage takes, edit clips, mix tracks and adjust headphone cues from your phone or tablet. Great for recording yourself from across the room.

[Latest public release](https://github.com/rmcgaughey-prog/luna-remote-control/releases/latest) · [Illustrated user guide](https://github.com/rmcgaughey-prog/luna-remote-control/blob/main/docs/USER-GUIDE.md)

## Install and get started

1. Open the provided `.lunaaddon` installer in LUNA. Published versions can also be imported from the public GitHub repository in the LUNA Add Ons showcase.
2. Open a LUNA session. Choose **Add Ons → Open on Device**.
3. Scan the QR code or open the link on your phone or tablet. Enter its four-digit pairing code in LUNA and choose **LUNA Remote Control**.

Requires **LUNA 3.1.4 or later** with Open on Device available. Tested on iPhone and iPad; Android compatibility has not been device-tested. Connect the computer and device to the same trusted local network.

## What you can do

- Track from across the room with an expandable Bar & Beat counter, visual metronome, record, manual punch, automatic punch and loop recording.
- Arm tracks, monitor inputs, adjust rolls, drop markers, manage takes, and create new tracks or empty playlists.
- Focus Tracks, Mixer and Edit with Track View filters and shared Track Show/Hide presets. Apply visibility to LUNA explicitly or change only your remote device.
- Recall, capture and edit shared User Prefs profiles from the Setup panel.
- Edit the arrangement with waveforms, touch clip grips, clip gain, fades, crossfades, cut/copy/paste, trim, nudge, slip, healing and track transfers. Preview and apply straight, swing or groove quantize to MIDI.
- Arm tracks and monitor inputs directly from Mixer with R and I. Mix channels, bypass inserts, recall track presets and adjust headphone cue mixes.
- Set Subdivision Click source, subdivision and sound levels remotely from Setup.
- Save named cue mixes, take ratings, notes and session bookmarks.

See the [illustrated user guide](https://github.com/rmcgaughey-prog/luna-remote-control/blob/main/docs/USER-GUIDE.md) for the complete workflow, controls, and troubleshooting.

Recording, editing and audio monitoring are performed by LUNA on your computer. Apollo ARM and Auto Gain depend on compatible host hardware; headphone cue outputs must be routed in LUNA. No live audio stream is sent to the paired device.

LUNA Remote Control uses LUNA’s local device pairing and engine connection. No external services, analytics or additional accounts are required.

## Track View (v1.1)

Open **Track View** just below the tabs on Tracks, Mixer or Edit. Select a track type, a name-based group, a saved view, or All Tracks. Choosing a view changes only the current Remote Control device. Use Follow LUNA visibility to mirror the Timeline and Mixer visibility in LUNA. Armed tracks remain accessible in Tracks.

While stopped, use Apply view in LUNA to show only the selected view's tracks and buses in LUNA, or Show All in LUNA to restore the full channel list. Expand Customize tracks to choose a custom selection, show or hide individual channels in LUNA, save a named preset or update an existing preset. Named presets are shared with Track Show/Hide via the session, including its existing keyboard assignments.

## Studio Setup (v1.2)

Open **Setup** below the view tabs and choose a saved User Prefs profile. Tap **Apply Profile** while stopped. Open **Saved Settings** to compare saved and actual LUNA values and see any settings that LUNA could not apply. Profiles are shared with the standalone User Prefs Add On through LUNA's persistent preference store. Use **Refresh** when a profile was changed on another device.

Choose **Capture Current** to create a profile from available current settings, or **New Profile** to choose individual settings. Select **Keep current** to leave a value unchanged. Use **Edit Profile** to rename or change a saved profile. Delete requires a second confirmation. Application-wide settings are labelled LUNA-wide. Existing audio-track tempo modes are changed only when included explicitly, and mixed track modes are skipped when capturing. Timeline display settings may bring LUNA's Timeline forward, as in the standalone User Prefs Add On.


## Mixer recording controls (v1.3)

Use **R** to record-enable an audio or instrument track and **I** to enable input monitoring on an audio track. Red indicates record enable; green indicates input monitoring. These controls follow the same stopped-state requirements as the Tracks view. The managed Shape Click track is excluded from recording controls.

## Subdivision Click (v1.3)

Open **Setup → Subdivision Click** and connect to the desktop controller. The desktop window can remain closed while the controller runs. Choose **LUNA Click** for the native metronome, **LUNA + Shape** to add offbeats, or **All Shape** for custom beat and subdivision sounds. Choose 1/8 or 1/16, a palette, and individual sounds, levels and mutes. LUNA supplies Count In and the native click mute/K controls.

Shape modes require the stock Shape instrument and its factory sound library. On explicitly selecting a Shape mode, the controller prepares a managed Shape Click instrument track and generated click pattern, or reuses the existing one. If standalone Subdivision Click is installed, Remote Control delegates to its desktop controller (version 0.6.5 or later required). If an older standalone installation cannot respond, update it or remove it before using the embedded controller. Only one controller should own Shape.

When using All Shape, native click play/record flags are reserved by the controller; choose LUNA Click or LUNA + Shape before changing these settings or recalling a User Prefs profile that includes them. The native count-in remains available. For a clean mixdown, choose Click Off. To include the full custom click, choose All Shape, turn Click On, and route Shape Click to Main Output; Select mixdown range uses the arrangement length.


## MIDI Quantize (v1.4)

While stopped, tap a MIDI clip in **Edit** and expand **Quantize MIDI**. Choose **Selected Edit clip** for the visible piece, or **LUNA notes or range** to use a MIDI note or timeline selection already made in LUNA. Choose Straight, Swing or Groove, then set grid and timing strength. **Timing options** includes the anchor, safe range, maximum move and groove velocity strength.

Tap **Preview** to inspect proposed changes and skipped notes. **Apply Quantize** rechecks the target, applies the edits as one LUNA transaction and verifies the resulting MIDI. Notes that would cross a clip boundary or create a same-pitch overlap are protected. Note lengths, note-off bytes and controller positions are preserved. Confirm playback timing and Undo in LUNA when testing.

Use **Groove library** to capture timing and velocity accents from a previewed MIDI selection within one time signature. Give it a name and use the grid as the capture resolution. Import a Quantize `.groove.json` or library JSON to bring existing groove maps into Remote Control. The library is stored in LUNA and available on paired devices. Select Groove mode to use or export a saved groove.

For audio onset detection and warp edits, use standalone Quantize in LUNA.

## ClipTrace (v1.5)

Open **Mixer → Clipping Events** and tap **Start Monitoring**. Clear held OL lights in LUNA, then play the entire session to check for playback clipping. ClipTrace logs new clipping events from the meters LUNA exposes. Times are approximate. Playback monitoring is needed to catch clipping caused by gain, effects, or routing. This version does not scan audio files offline.

Select a finding to see its meter stage, side, routing and troubleshooting tip when available. **Locate** moves the stopped playhead to the finding, and **Show Channel** reveals the associated channel in Remote Control’s Mixer. Use **Play Once** or **Loop Audition** with adjustable rolls. **Stop Audition** ends playback and restores the prior loop settings when they still belong to the audition. After making a fix, use either audition mode to verify it. ClipTrace clears the event and stops the audition after a complete clean pass, even when session-wide monitoring is paused. Play Once stops at the end of its range. Loop Audition keeps looping while the meter still reports clipping or a pass can’t be verified. Clear a held OL light in LUNA if the meter stays latched. **Ignore** keeps a finding out of the Open list, and **Ignored → Restore** brings it back.

The desktop Add On monitors and keeps the log with the current session. Paired devices share that log. If the paired panel asks you to connect, open LUNA Remote Control in LUNA and tap **Connect / Retry**. Monitoring starts on demand and pauses when the session closes. The standalone ClipTrace keeps its own log.

## Performance Views (v1.6)

Tap **Performance** above the transport. Choose **Lyrics**, **Chords** or **Sections** to follow the playhead. The display uses LUNA’s timeline rulers and markers. Transcriptions still attached only to an audio source are excluded. Change text size on the current device and choose a countdown to the next section, bar or punch point. For punch countdowns, select In and Out markers in **Markers** first. The countdown uses the session tempo map and active playback speed. Tap an upcoming entry while stopped to locate it. **Exit Performance** returns to the regular controls.

Expand **Edit rulers and tempo** while stopped. Use **New entry** and enter a bar, beat and optional ticks, or use the playhead. Choose an existing entry to change its text or confirm deletion. Map changes require a location. Time signatures start at the first beat of a bar. **Tap Tempo** fills the BPM field. Use **Apply Map Change** to write it. Playback speed is available where LUNA exposes tempo percent and is separate from the tempo map.

For analysis, select a time range on one audio track in LUNA. **Detect Chords** and **Transcribe to Ruler** explicitly start a LUNA analysis job. Availability depends on the host and provider. Analysis may upload selected audio and replace ruler entries in the range. Progress and cancellation are shown when available.

## Mixer and Session & Export (v1.7)

Open **Mixer → FX / Sends** on a channel. Expand **Channel, routing & automation** to rename or color it, mark it as a device favorite, manage folders and groups, set solo safe, or create an aux bus. Choose an output and an aux destination. Add Route appends a send. Replace Routes replaces the selected output’s destinations after confirmation. Remove Route uses the chosen assignment. The Favorites mixer filter is local to the device.

Choose an automation mode or load fader breakpoints. Enter a bar, beat and optional ticks plus a native fader value to add or update a point. In **Plug-ins & parameters**, choose an insert slot. Search compatible plug-ins by name, category or favorite. Load, remove, move or copy to an empty slot, search presets by name or tag, and recall or favorite a preset. Adjust parameters exposed by LUNA. Search to narrow long parameter lists.

Open **Session & Export** below the tabs while stopped. Choose a recent session, create a session from a template, add a tag, or create a track from a favorite single-track preset. Import audio from the device into Sources. To copy a MIDI file into the session package, enter its absolute path on the LUNA computer. Check Unused Media previews the count without deleting files.

Choose Main or select multiple tracks and buses for separate WAV stems. Pick two markers, an existing LUNA selection, or a start and end in bars and beats. Enter an existing absolute folder on the host computer and a prefix. LUNA writes uniquely named WAV files there. The panel shows progress, supports cancellation and lists the output paths on completion. Use a local folder you can access from the host.

## Comp Takes (v1.8)

In **Takes**, select an audio track and expand **Comp Takes**. Tap **Use LUNA Selection** or enter the start and end in bars, beats and optional ticks and tap **Set Range**. The take rows show the audible pieces in that range, with ratings and notes. Tap a take, then **Audition Range**. Playback stops at the end of the passage and restores the previous playlist and loop settings. Use **Stop Audition** to finish early.

Name a new comp and tap **New Comp**. This creates and activates a dedicated empty playlist. Select a source take and tap **Promote to Comp** to copy the passage at the same position. A later promotion layers over the previous one. Use **Hear Comp** to check the result. The original playlists are preserved. A promotion needs continuous audio, and copied fades are omitted. For a take with fades, warps or overlaps, promote a single visible piece at a time. Check the transitions in LUNA.

For multitrack comping, select **Additional tracks** before creating the comp. The tracks must have matching take versions. Audition and promote the same passage across those tracks. A grouped promotion uses one native transaction. For this preview, use plain audio pieces without fades or warps for grouped promotion.

## Advanced Edit and MIDI (v1.9)

Choose **Edit** and select a clip. Set the snap grid and straight, triplet or dotted modifier. For custom nudges, select **Custom ticks** under Nudge step and set the number of display ticks.

**Range edits** works on audio tracks. Choose tracks and enter the start and end, or use the selected clip or LUNA selection. Snap Range rounds both edges to the grid. Select in LUNA sends the range to the host. Duplicate, Clear, Consolidate and Add Fades require whole, unobscured clips on every affected track. Duplicate needs empty space immediately after the range. Clear and Consolidate require a second tap. The editor restores the prior selection after these edits.

For an isolated audio clip, **Envelopes & warp** edits clip gain, track fader and pan breakpoints. Clip gain is in dB. Track controls use native values. The position fields are absolute bar, beat and optional ticks. Read Transients uses existing source analysis. Choose a transient to locate it or align it to a new position using a warp marker. Markers must stay inside the clip and in order.

For an isolated MIDI clip, open **Piano Roll**. Tap a note to edit its pitch, start, end and velocity. Drag to draft a move, then tap Apply Changes. Tap empty space to draft a new note and tap Add Note. Use the semitone buttons to transpose. Mute and Delete act on the selected note. Timing changes preserve release information and leave unrelated controllers alone. Unmute a note before changing its pitch or timing.
