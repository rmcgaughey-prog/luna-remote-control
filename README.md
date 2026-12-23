# LUNA Remote Control
**By R-McG · v1.2.0**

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
- Edit the arrangement with waveforms, touch clip grips, clip gain, fades, crossfades, cut/copy/paste, trim, nudge, slip, healing and track transfers.
- Mix channels, bypass inserts, recall track presets and adjust headphone cue mixes.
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

