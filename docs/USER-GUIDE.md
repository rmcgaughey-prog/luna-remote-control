# LUNA Remote Control — User Guide

**R-McG · v1.9.0**

Control LUNA from your phone or tablet!!! Control LUNA’s transport, punch in, manage takes, edit clips, mix tracks and adjust headphone cues from your phone or tablet. Great for recording yourself from across the room.

## Get connected

**Requirements:** LUNA 3.1.4 or later with Open on Device available, an open LUNA session, and a phone, tablet or another computer on the same trusted local network. Tested on iPhone and iPad. Android Chrome and other browsers may work but have not been device-tested.

![Open on Device and pairing workflow](images/pairing.svg)

1. Download the `LUNA-Remote-Control-1.4.0.lunaaddon` file from the latest GitHub release and open it in LUNA. You can also import the public repository URL in LUNA's Add Ons showcase.
2. Open a session in LUNA and choose **Add Ons → Open on Device**.
3. Scan the QR code with your device's camera or open the provided link in its browser.
4. Enter the four-digit code shown on your device into LUNA's Pair Device prompt. Choose **LUNA Remote Control** on the paired device.

The device controls your open LUNA session. Recording and playback take place on the LUNA computer, through its audio interface and studio monitoring. Pair devices you trust and remove access in LUNA's Add Ons device settings when it is no longer needed.

## Focus tracks with Track View

![Track View on a tablet](images/track-view.png)

Open **Track View** below the view tabs in Tracks, Mixer or Edit. Choose **All Tracks**, a track type, a name-based group, a saved preset, or **Follow LUNA visibility**. This changes the current remote device's displayed tracks. Armed tracks remain accessible in Tracks.

While stopped, tap **Apply view in LUNA** to change which tracks and buses appear in LUNA's Timeline and Mixer, or **Show All in LUNA** to restore all managed channels. Choose **Follow LUNA visibility** to mirror host changes made by another device or the desktop.

Expand **Customize tracks** to select individual channels, capture the current LUNA view, or show and hide channels directly. Tap **Use Selected as Remote View** to preview a custom view. Name it and tap **Save Preset** to share it with Track Show/Hide in the current session. Select an existing saved preset and use **Update Selected Preset** to change its membership.

## Studio Setup and User Prefs

![Setup panel showing saved profiles](images/studio-setup.png)

Open **Setup** under the tabs. Choose a named User Prefs profile and tap **Apply Profile** while stopped. Existing profiles from the standalone User Prefs Add On are shared automatically through LUNA's native profile library. **Saved Settings** shows the saved values, the current LUNA values, and any settings that could not be applied. Tap **Refresh** if you edit a profile in another Add On or on another device.

Tap **Capture Current** to start a profile with available settings from the current LUNA session, or **New Profile** to build a selective profile. Name the profile and choose settings in the grouped editor. **Keep current** leaves a setting untouched. **Edit Profile** lets you change or rename a saved profile. Delete requires confirmation. Session settings apply to the open session; LUNA-wide preferences affect the entire app. Timeline display recall may bring the native Timeline forward.

## Subdivision Click

Open **Setup → Subdivision Click**. With transport stopped, choose **LUNA Click**, **LUNA + Shape** for native beats with subdivisions, or **All Shape** for custom beats and subdivisions. The Shape modes use LUNA’s factory Shape library and prepare or reuse a managed Shape Click track. Choose **1/8** or **1/16**, then adjust the palette, sounds, levels and mutes. LUNA provides Count In and the native click switch. The desktop controller can run with its window closed.

If standalone Subdivision Click is installed, Remote Control uses its desktop controller. Version 0.6.5 or later supports this connection. In **All Shape**, switch to **LUNA Click** or **LUNA + Shape** before changing native click playback or recording flags, including through a User Prefs profile. Turn **Click Off** for a clean mixdown. To include the full custom click, choose **All Shape**, enable the click, route Shape Click to Main Output and use **Select mixdown range**.

## Record yourself

### Set up the track

![REC and IN track controls in a demonstration session](images/track-controls-example.png)

- Open **Tracks**. Search by track name. Tap **REC** to arm the desired tracks and **IN** to enable or disable forced input monitoring. A checkbox selects a track for operations such as playlist creation or duplication.
- If necessary, select an audio track and assign an available input using **Input source**. Check the armed-track summary and input errors before recording.
- Set pre-roll, post-roll and count-in. Tap the roll controls to enable them, and choose a duration or enter custom bars, beats and ticks. Choose when the click should play in Recording settings.
- Use **New Track** to create mono or stereo audio or an instrument track, name and color it, and optionally assign an input and arm it.
- Select a track and open **Auto Gain** to start a measurement on supported hardware. Finish or stop Auto Gain before starting a take.

### Make a take

1. Tap the main Bar & Beat digits and enter a location such as `32 1`. Tap **Locate**. You may also use a marker.
2. Tap **Record** and perform. With Loop off and the play start outside the current recording range, LUNA Remote Control prepares a fallback range using the minutes selected in Recording settings.
3. Tap **Stop** when finished. Track record enables remain set.
4. Tap **Record Again** for a fresh recording on empty playlists at the previous recording start and range. Use **Audition Last Take** to play the most recent captured clips.

The last-take actions refer to the last recording captured from the currently connected controller session. After reopening the controller, record another take to make them available. If forced input monitoring is enabled, turn it off when you want to hear playback.

## Expand the tracking display

![Tracking view controls in portrait and landscape](images/tracking-view.svg)

Tap **Expand** beside the application title for a screen-fitting counter with transport. Rotate the device for portrait or landscape use. Tap **Standard** to return to your previous view.

- **Start** returns to the arrangement start. **Stop**, **Play**, **Record**, **Loop** and **Mark** remain available.
- Change the digit color using **Color**. The visual metronome flashes white on beat one and red on other beats.
- Tap the counter while stopped, type a bar and beat with optional ticks, and tap **Locate**.
- `32 1`, `32/1` and `32|1` all locate bar 32, beat 1. `32 1 234` adds 234 display ticks.
- **ARM** toggles LUNA's Accelerated Realtime Monitoring when the host is in Apollo mode and stopped.

## Manual punch, automatic punch and loop recording

### Manual punch

Arm the track, tap **Play**, then tap **Punch In** at the desired point. Tap **Punch Out** to end capture, and **Stop** to stop playback. For an existing recording range, make sure the playhead is within that range.

### Automatic punch

![Marker-based punch and repeated range](images/recording-range.svg)

1. In **Markers**, create or choose two markers. You can drop a marker during playback using **Mark** in the transport, then edit its name and color.
2. Select those markers in **Punch In** and **Punch Out**. Tap **Set Range** to place LUNA's native recording marks.
3. Arm the required tracks. Tap **Punch Record** for one pass or **Loop Record** to repeat the selected range.
4. LUNA handles count-in, pre-roll and the native recording boundaries. Post-roll applies to single-pass recording.

For general loop recording, set a valid range in LUNA or from Edit using **Set In** and **Set Out**, enable Loop, then tap **Loop Rec**. Native audio loop passes become Take versions. Turn off Merge MIDI when recording separate MIDI takes.

## Manage takes and tracks

- In **Tracks**, select one or more tracks and tap **New Playlist** to create empty versions. Existing clips remain in the previous playlists.
- Use **Duplicate Track (Empty)** to copy selected tracks' routing, plug-ins and I/O without clips or automation. The new tracks become selected, unarmed and with input monitoring off.
- In **Takes**, choose a track and playlist or take. **Recall Take** switches the active version. **Audition Take** selects it and plays its clip range.
- Rename the selected playlist directly. Rate takes and write notes, then tap **Save Rating & Notes**. Ratings and notes are stored in the LUNA session and follow the specific playlist.
- Tap **Save Bookmark** for a named native session restore point. LUNA already auto-saves ordinary changes; the bookmark is available through its version-opening workflow.

## Edit the arrangement

Open **Edit** for audio waveforms, MIDI clips, markers and the live playhead. Select a track bank or search by name. Use the time-page arrows or swipe in **Navigate** mode, and zoom from a beat to 64 bars. **Follow** pages the view as playback advances.

![A selected clip with visible grip colors in a demo arrangement](images/edit-timeline-example.png)

![Blue move, white trim, amber fades and the edit cursor](images/edit-handles.svg)

While stopped, select a clip. In **Edit clips** mode, drag its body to move. The blue grip also moves the piece. Drag the white edge grips to shorten or extend within available source audio, or drag the amber upper grips to create or adjust fades. A vertical swipe scrolls the page. **Navigate** mode makes a swipe over the body scroll the timeline instead.

| Control | Action |
| --- | --- |
| Move Here / Copy Here | Move or copy the selected visible clip piece to the edit cursor |
| Split | Separate at the cursor |
| Trim In / Trim Out | Shorten a fully visible clip to the cursor |
| Fade In / Fade Out | Make a fade from the actual clip boundary to the cursor |
| Clear In / Clear Out | Remove the corresponding plain fade |
| Clip Gain | Enter static dB gain or use the −1/+1 dB buttons |
| Mute Clip | Toggle clip mute |
| Set In / Set Out | Set the native loop or punch marks independently from the playhead |
| Undo / Redo | LUNA's native edit history |

Tap a blank part of the arrangement or enter an exact cursor location to position the edit cursor independently. Tap the ruler while stopped or use **Locate** to move the playhead. The snap menu applies to touch edits, while typed bar, beat and tick positions remain exact.

### Crossfades and curves

Expand **Crossfades & curves**. Select an audio clip next to another audio clip, choose the edit before or after it, enter the fade length in milliseconds and choose centered, before or after alignment. Tap **Crossfade**.

Both audio sources must have enough material to cover the chosen alignment. If LUNA reports insufficient source audio, shorten the crossfade or use another alignment. Choose linear, equal-power or logarithmic shape and curvature, then apply the curve to existing fades. Clear Crossfade removes the two halves.

### More clip edits

Expand **More clip edits** to access:

- Rename Clip and Rename Playlist.
- Cut, Copy, Paste, Duplicate and Delete. Select the destination track and position the cursor for Paste. Duplicate places a copy immediately after the selected audible piece.
- Move to Track and Copy to Track. Choose a compatible destination track and position the cursor.
- Nudge left or right by the chosen grid step.
- Slip left or right by the selected millisecond step, moving audio inside its original clip boundaries.
- Heal Previous or Heal Next to join adjoining pieces that continue the same source audio.

Whole-clip operations require a fully visible clip. Native Cut, Copy, clip gain and Slip require an isolated audio or compatible clip to avoid unintentionally editing hidden overlapping clips. Cross-track moves require compatible track types and stem formats. Edit actions follow LUNA's native undo behavior.

## Advanced Edit and MIDI

Choose **Edit** and select a clip. Set the snap grid and straight, triplet or dotted modifier. For custom nudges, select **Custom ticks** under Nudge step and set the number of display ticks.

**Range edits** works on audio tracks. Choose tracks and enter the start and end, or use the selected clip or LUNA selection. Snap Range rounds both edges to the grid. Select in LUNA sends the range to the host. Duplicate, Clear, Consolidate and Add Fades require whole, unobscured clips on every affected track. Duplicate needs empty space immediately after the range. Clear and Consolidate require a second tap. The editor restores the prior selection after these edits.

For an isolated audio clip, **Envelopes & warp** edits clip gain, track fader and pan breakpoints. Clip gain is in dB. Track controls use native values. The position fields are absolute bar, beat and optional ticks. Read Transients uses existing source analysis. Choose a transient to locate it or align it to a new position using a warp marker. Markers must stay inside the clip and in order.

For an isolated MIDI clip, open **Piano Roll**. Tap a note to edit its pitch, start, end and velocity. Drag to draft a move, then tap Apply Changes. Tap empty space to draft a new note and tap Add Note. Use the semitone buttons to transpose. Mute and Delete act on the selected note. Timing changes preserve release information and leave unrelated controllers alone. Unmute a note before changing its pitch or timing.

## Comp Takes

In **Takes**, select an audio track and expand **Comp Takes**. Tap **Use LUNA Selection** or enter the start and end in bars, beats and optional ticks and tap **Set Range**. The take rows show the audible pieces in that range, with ratings and notes. Tap a take, then **Audition Range**. Playback stops at the end of the passage and restores the previous playlist and loop settings. Use **Stop Audition** to finish early.

Name a new comp and tap **New Comp**. This creates and activates a dedicated empty playlist. Select a source take and tap **Promote to Comp** to copy the passage at the same position. A later promotion layers over the previous one. Use **Hear Comp** to check the result. The original playlists are preserved. A promotion needs continuous audio, and copied fades are omitted. For a take with fades, warps or overlaps, promote a single visible piece at a time. Check the transitions in LUNA.

For multitrack comping, select **Additional tracks** before creating the comp. The tracks must have matching take versions. Audition and promote the same passage across those tracks. A grouped promotion uses one native transaction. For this preview, use plain audio pieces without fades or warps for grouped promotion.

## Mixer and Session & Export

Open **Mixer → FX / Sends** on a channel. Expand **Channel, routing & automation** to rename or color it, mark it as a device favorite, manage folders and groups, set solo safe, or create an aux bus. Choose an output and an aux destination. Add Route appends a send. Replace Routes replaces the selected output’s destinations after confirmation. Remove Route uses the chosen assignment. The Favorites mixer filter is local to the device.

Choose an automation mode or load fader breakpoints. Enter a bar, beat and optional ticks plus a native fader value to add or update a point. In **Plug-ins & parameters**, choose an insert slot. Search compatible plug-ins by name, category or favorite. Load, remove, move or copy to an empty slot, search presets by name or tag, and recall or favorite a preset. Adjust parameters exposed by LUNA. Search to narrow long parameter lists.

Open **Session & Export** below the tabs while stopped. Choose a recent session, create a session from a template, add a tag, or create a track from a favorite single-track preset. Import audio from the device into Sources. To copy a MIDI file into the session package, enter its absolute path on the LUNA computer. Check Unused Media previews the count without deleting files.

Choose Main or select multiple tracks and buses for separate WAV stems. Pick two markers, an existing LUNA selection, or a start and end in bars and beats. Enter an existing absolute folder on the host computer and a prefix. LUNA writes uniquely named WAV files there. The panel shows progress, supports cancellation and lists the output paths on completion. Use a local folder you can access from the host.

## Performance Views

Tap **Performance** above the transport. Choose **Lyrics**, **Chords** or **Sections** to follow the playhead. The display uses LUNA’s timeline rulers and markers. Transcriptions still attached only to an audio source are excluded. Change text size on the current device and choose a countdown to the next section, bar or punch point. For punch countdowns, select In and Out markers in **Markers** first. The countdown uses the session tempo map and active playback speed. Tap an upcoming entry while stopped to locate it. **Exit Performance** returns to the regular controls.

Expand **Edit rulers and tempo** while stopped. Use **New entry** and enter a bar, beat and optional ticks, or use the playhead. Choose an existing entry to change its text or confirm deletion. Map changes require a location. Time signatures start at the first beat of a bar. **Tap Tempo** fills the BPM field. Use **Apply Map Change** to write it. Playback speed is available where LUNA exposes tempo percent and is separate from the tempo map.

For analysis, select a time range on one audio track in LUNA. **Detect Chords** and **Transcribe to Ruler** explicitly start a LUNA analysis job. Availability depends on the host and provider. Analysis may upload selected audio and replace ruler entries in the range. Progress and cancellation are shown when available.

## ClipTrace clipping events

Open **Mixer → Clipping Events** and tap **Start Monitoring**. Clear held OL lights in LUNA, then play the entire session. ClipTrace logs new clipping events from the meters LUNA exposes, with approximate playback positions. Select an event to see its channel, meter and routing details when available.

Tap **Locate** while stopped, or **Show Channel** to bring its channel into view in Remote Control. Adjust the rolls and choose **Play Once** or **Loop Audition**. A complete clean pass clears the event, stops the audition and restores the previous loop settings. Auditions can check the selected meter while session-wide monitoring is paused. If the meter still reports clipping or a pass cannot be verified, the event remains listed. Use **Stop Audition** to exit a loop manually.

Use **Ignore** and **Ignored → Restore** to manage the shared session log. Recording, processing and metering stay in LUNA on the host computer.

## Quantize MIDI

![Quantize controls in Edit](../screenshot.png)

With transport stopped, select a MIDI clip in **Edit** and open **Quantize MIDI**. Use **Selected Edit clip** for the visible piece, or **LUNA notes or range** for an existing MIDI selection in LUNA. Choose straight, swing or groove timing, then tap **Preview**. Adjust timing strength, anchor, safe range, maximum movement and groove velocity strength as needed. Tap **Apply Quantize** to verify the target and apply the edit in one LUNA Undo step.

In **Groove library**, capture the previewed MIDI timing and accents within one time signature, import an existing Quantize groove or library JSON, or export a selected groove. Saved maps are available across paired devices through LUNA. Use standalone Quantize for audio onset detection and warping.

## Mix remotely

![Mixer with R and I buttons](images/mixer-record.png)

While stopped, tap **R** on an audio or instrument channel to record-enable it and **I** on an audio channel to enable input monitoring. The controls reflect LUNA’s current track state.

![Mixer channel strips and bank controls](images/mixer-controls.svg)

Open **Mixer** for track and bus faders, stereo or mono pans, mute, solo and live meters. Main Output appears in the channel banks.

- Swipe across the strips to scroll. Swipe again at an edge to switch banks, swipe the bank number directly, or use the arrows.
- Search, filter all channels/tracks/buses/armed/system channels, and expand or collapse folders in All channels.
- Drag faders or pan controls for native continuous edits. Double-tap or double-click to reset a control to LUNA's default.
- Tap **FX / Sends** for the loaded plug-ins, native bypass/enable switches, existing aux sends and compatible track presets. Applying a track preset while stopped replaces channel mixer, plug-in and send settings.

## Create a headphone cue mix

![Independent main and headphone cue paths](images/cue-routing.svg)

Open **Cues** and choose the desired cue bus. Set the cue output level and mute, then each channel's cue level, pan, mute, pre-fader and send-enable controls where available. The cue-specific metronome and count-in controls change their send to the chosen cue; Metronome · Main controls the main click.

Assign the cue bus to a headphone or compatible hardware output in LUNA. The remote indicates an unassigned output. Hardware cue monitoring depends on the host configuration.

While stopped, give the mix a name and tap **Save Mix**. Choose the saved mix and tap **Recall Mix** to restore its cue bus and channel settings. Mixes are stored with the LUNA session and selected cue. Newly added tracks retain their settings, and unavailable tracks are skipped.

## Troubleshooting

| Situation | Check |
| --- | --- |
| The phone cannot connect | Confirm both devices can reach each other on the same network. Guest/hotel Wi-Fi may isolate devices; use a trusted private network or hotspot and create a new pairing link. |
| Record is unavailable | Arm a valid audio or instrument track, assign its input, check input errors and stop any ongoing Auto Gain measurement. |
| No headphone audio | Confirm LUNA's cue routing and the actual interface or headphone connection. |
| ARM is unavailable | ARM requires Apollo mode. Other audio engines still support the regular remote controls. |
| Clip grips are missing | Stop playback and record, select the clip in Edit and zoom in if a boundary is off-screen. Frozen or overlapping clips limit certain edits. |
| Browser disconnects during capture | LUNA may continue recording. Reconnect and check the actual transport before taking another action. |
| Android | Use a compatible browser on the local network; Android compatibility is currently unverified. |

**Privacy and data:** LUNA Remote Control uses LUNA's pairing gateway and the SDK's native session connection. It has no external service, telemetry or additional account requirement. The illustrations use demonstration sessions or diagrams.
