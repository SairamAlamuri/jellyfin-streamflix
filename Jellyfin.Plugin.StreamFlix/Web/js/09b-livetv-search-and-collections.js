    function parseChannelSortNumber(ch) {
        if (!ch) {
            return Number.POSITIVE_INFINITY;
        }
        var raw = String(ch.Number || ch.ChannelNumber || '').trim();
        if (!raw) {
            return Number.POSITIVE_INFINITY;
        }
        var m = raw.match(/^(\d+)(?:[.-](\d+))?/);
        if (!m) {
            return Number.POSITIVE_INFINITY;
        }
        var major = parseInt(m[1], 10);
        var minor = m[2] ? (parseInt(m[2], 10) / 1000) : 0;
        return isNaN(major) ? Number.POSITIVE_INFINITY : (major + minor);
    }

    function ensureLiveTvHubDataLoaded(forceRefresh) {
        if (!(typeof isLiveTvEnabledForCurrentProfile === 'function' && isLiveTvEnabledForCurrentProfile())) {
            return null;
        }
        var auth = getJellyfinAuthContext();
        if (!auth || !auth.userId || !auth.token) {
            return null;
        }
        var existing = state.liveTvData;
        var sameUser = existing && normalizeGuid(existing.userId) === normalizeGuid(auth.userId);
        if (sameUser && !forceRefresh) {
            if (existing.loading) {
                return existing;
            }
            if (existing.loaded && (Date.now() - (Number(existing.ts) || 0)) < 90000) {
                return existing;
            }
        }

        var entry = sameUser ? existing : {
            userId: auth.userId,
            loading: true,
            loaded: false,
            forbidden: false,
            ts: 0,
            channels: [],
            onNow: [],
            recordings: []
        };
        entry.loading = true;
        state.liveTvData = entry;

        var uid = encodeURIComponent(auth.userId);
        var pChannels = apiFetch('/LiveTv/Channels?userId=' + uid + '&EnableImages=true&EnableUserData=true&AddCurrentProgram=true&Fields=PrimaryImageAspectRatio,ChannelInfo,Overview&Limit=300')
            .catch(function (err) {
                if (err && (err.status === 401 || err.status === 403)) {
                    entry.forbidden = true;
                }
                return { Items: [] };
            });
        var pOnNow = apiFetch('/LiveTv/Programs/Recommended?userId=' + uid + '&IsAiring=true&HasAired=false&EnableImages=true&EnableUserData=true&Limit=36&Fields=Overview,PrimaryImageAspectRatio,ChannelInfo')
            .catch(function () { return { Items: [] }; });
        var pRecs = apiFetch('/LiveTv/Recordings?userId=' + uid + '&EnableImages=true&EnableUserData=true&Limit=36&Fields=Overview,PrimaryImageAspectRatio')
            .catch(function () { return { Items: [] }; });

        Promise.all([pChannels, pOnNow, pRecs]).then(function (resArr) {
            if (state.liveTvData !== entry || normalizeGuid(getJellyfinAuthContext().userId) !== normalizeGuid(auth.userId)) {
                return;
            }
            var rawChannels = (resArr[0] && Array.isArray(resArr[0].Items)) ? resArr[0].Items : [];
            rawChannels.sort(function (a, b) {
                var na = parseChannelSortNumber(a);
                var nb = parseChannelSortNumber(b);
                if (na !== nb) {
                    return na - nb;
                }
                var sa = String((a && (a.SortName || a.Name)) || '').toLowerCase();
                var sb = String((b && (b.SortName || b.Name)) || '').toLowerCase();
                return sa < sb ? -1 : (sa > sb ? 1 : 0);
            });
            var onNowItems = (resArr[1] && Array.isArray(resArr[1].Items)) ? resArr[1].Items : [];
            var recItems = (resArr[2] && Array.isArray(resArr[2].Items)) ? resArr[2].Items : [];

            entry.channels = rawChannels;
            entry.onNow = onNowItems;
            entry.recordings = recItems;
            entry.loading = false;
            entry.loaded = true;
            entry.ts = Date.now();

            if (document.getElementById('streamflix-cinema-hub')
                && (state.activeCategory === 'livetv' || entry.forbidden || (state.activeCategory === 'all' && rawChannels.length > 0))) {
                renderCinemaHubContents();
            }
        }).catch(function () {
            if (state.liveTvData === entry) {
                entry.loading = false;
                entry.loaded = true;
                entry.ts = Date.now();
                if (document.getElementById('streamflix-cinema-hub') && state.activeCategory === 'livetv') {
                    renderCinemaHubContents();
                }
            }
        });

        return entry;
    }

    function computeLiveProgramProgress(prog) {
        if (!prog || !prog.StartDate || !prog.EndDate) {
            return { pct: 0, timeWindow: '', leftLabel: '', airing: false };
        }
        var sMs = Date.parse(prog.StartDate);
        var eMs = Date.parse(prog.EndDate);
        if (isNaN(sMs) || isNaN(eMs) || eMs <= sMs) {
            return { pct: 0, timeWindow: '', leftLabel: '', airing: false };
        }
        var nowMs = Date.now();
        var airing = nowMs >= sMs && nowMs < eMs;
        var pct = airing ? Math.min(100, Math.max(3, Math.round((nowMs - sMs) / (eMs - sMs) * 100))) : 0;
        var timeWindow = '';
        try {
            var fmt = function (ms) { return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
            timeWindow = fmt(sMs) + ' – ' + fmt(eMs);
        } catch (eFmt) {}
        var leftMins = airing ? Math.max(1, Math.round((eMs - nowMs) / 60000)) : 0;
        var leftLabel = airing ? (leftMins >= 60 ? (Math.floor(leftMins / 60) + 'h ' + (leftMins % 60 ? (leftMins % 60) + 'm ' : '') + 'left') : (leftMins + 'm left')) : '';
        return { pct: pct, timeWindow: timeWindow, leftLabel: leftLabel, airing: airing };
    }

    function buildLiveTvCardHtml(item, mode) {
        if (!item || !item.Id) {
            return '';
        }
        var isRecording = mode === 'recording' || item.Type === 'Recording' || (item.Type !== 'TvChannel' && item.Type !== 'Program');
        var isProgramCard = !isRecording && (mode === 'program' || item.Type === 'Program');
        var prog = isProgramCard ? item : (item.CurrentProgram || null);
        var timing = prog ? computeLiveProgramProgress(prog) : { pct: 0, timeWindow: '', leftLabel: '', airing: false };
        var isFav = Boolean(item.UserData && item.UserData.IsFavorite);
        var isRadio = item.ChannelType === 'Radio';
        var chNum = String(item.Number || item.ChannelNumber || '').trim();
        var chName = isProgramCard ? String(item.ChannelName || item.Name || '') : String(item.Name || 'Channel');
        var mainTitle = isRecording
            ? String(item.Name || 'Recording')
            : (prog && prog.Name ? String(prog.Name) : chName);
        var subLine = isRecording
            ? ([item.EpisodeTitle || '', formatRuntimeTicks(item.RunTimeTicks).trim()].filter(Boolean).join(' · ') || buildCardMetaText(item))
            : (isProgramCard
                ? ([chNum ? ('CH ' + chNum) : '', chName, timing.leftLabel || timing.timeWindow].filter(Boolean).join(' · '))
                : (prog && prog.Name
                    ? ([timing.timeWindow, timing.leftLabel].filter(Boolean).join(' · ') || (prog.EpisodeTitle || 'On Now'))
                    : (isRadio ? 'Live Radio Stream' : 'Live Broadcast')));

        var wideBgUrl = '';
        var logoBadgeUrl = '';
        if (isRecording) {
            wideBgUrl = getItemBackdropUrl(item, 640);
        } else if (isProgramCard) {
            if ((item.BackdropImageTags && item.BackdropImageTags.length > 0) || (item.ImageTags && (item.ImageTags.Thumb || item.ImageTags.Primary))) {
                wideBgUrl = getItemBackdropUrl(item, 640);
            }
            if (item.ChannelId && item.ChannelPrimaryImageTag) {
                logoBadgeUrl = apiBase() + '/Items/' + encodeURIComponent(item.ChannelId) + '/Images/Primary?maxWidth=220&quality=88';
            } else if (!wideBgUrl && item.ChannelId) {
                logoBadgeUrl = apiBase() + '/Items/' + encodeURIComponent(item.ChannelId) + '/Images/Primary?maxWidth=320&quality=88';
            }
        } else {
            if (item.BackdropImageTags && item.BackdropImageTags.length > 0) {
                wideBgUrl = apiBase() + '/Items/' + encodeURIComponent(item.Id) + '/Images/Backdrop/0?maxWidth=640&quality=85';
            } else if (prog && prog.Id && ((prog.BackdropImageTags && prog.BackdropImageTags.length > 0) || (prog.ImageTags && (prog.ImageTags.Thumb || prog.ImageTags.Primary)))) {
                wideBgUrl = getItemBackdropUrl(item, 640);
            }
            if (item.ImageTags && item.ImageTags.Primary) {
                logoBadgeUrl = apiBase() + '/Items/' + encodeURIComponent(item.Id) + '/Images/Primary?maxWidth=320&quality=90';
            }
        }

        var showLivePill = !isRecording && (timing.airing || item.Type === 'TvChannel' || isProgramCard);
        var pctBar = isRecording
            ? ((item.UserData && item.UserData.PlayedPercentage) ? Math.min(100, Math.max(2, Math.round(item.UserData.PlayedPercentage))) : 0)
            : timing.pct;

        return ''
            + '<div class="bfx-ltv-card' + (wideBgUrl ? ' has-backdrop' : ' is-logo-stage') + '" data-item-id="' + escapeHtml(item.Id) + '" tabindex="0" role="button" aria-label="' + escapeHtml((chNum ? 'Channel ' + chNum + ' ' : '') + chName + (mainTitle !== chName ? ' — ' + mainTitle : '')) + '">'
            + '  <div class="bfx-ltv-media">'
            + (wideBgUrl
                ? '    <img class="bfx-ltv-bg" loading="lazy" decoding="async" src="' + escapeHtml(wideBgUrl) + '" alt="" data-bfx-img="fade" />'
                : '')
            + '    <div class="bfx-ltv-scrim"></div>'
            + (!wideBgUrl && logoBadgeUrl
                ? '    <div class="bfx-ltv-center-logo"><img loading="lazy" decoding="async" src="' + escapeHtml(logoBadgeUrl) + '" alt="" data-bfx-img="fade" /></div>'
                : (!wideBgUrl
                    ? '    <div class="bfx-ltv-center-fallback">' + icon('tv') + '<span>' + escapeHtml(chNum || chName.slice(0, 6)) + '</span></div>'
                    : ''))
            + '    <div class="bfx-ltv-top-badges">'
            + (showLivePill
                ? '      <span class="bfx-ltv-live-pill"><span class="bfx-ltv-live-dot"></span>' + (isRadio ? 'RADIO' : 'LIVE') + '</span>'
                : (isRecording ? '      <span class="bfx-ltv-rec-pill">DVR</span>' : ''))
            + (chNum ? '      <span class="bfx-ltv-chnum">CH ' + escapeHtml(chNum) + '</span>' : '')
            + '    </div>'
            + '    <div class="bfx-ltv-quick-actions">'
            + (!isProgramCard
                ? '      <button type="button" class="streamflix-qbtn' + (isFav ? ' active' : '') + '" data-action="fav" title="' + (isFav ? 'Remove favorite channel' : 'Favorite channel') + '" aria-label="Favorite">' + icon(isFav ? 'check' : 'plus') + '</button>'
                : '')
            + '      <button type="button" class="streamflix-qbtn" data-action="info" title="Program &amp; Schedule" aria-label="Details">' + icon('info') + '</button>'
            + '    </div>'
            + '    <button type="button" class="streamflix-wide-play bfx-ltv-play" data-action="play" title="' + (isRecording ? 'Play Recording' : ('Watch ' + escapeHtml(chName) + ' Live')) + '" aria-label="Watch Live">' + icon('play') + '</button>'
            + (wideBgUrl && logoBadgeUrl
                ? '    <div class="bfx-ltv-corner-logo"><img loading="lazy" decoding="async" src="' + escapeHtml(logoBadgeUrl) + '" alt="" data-bfx-img="fade" /></div>'
                : '')
            + (pctBar > 0
                ? '    <div class="streamflix-progress-track"><div class="streamflix-progress-fill" style="width:' + pctBar + '%;"></div></div>'
                : '')
            + '  </div>'
            + '  <div class="bfx-ltv-body">'
            + '    <div class="bfx-ltv-chline">'
            + '      <span class="bfx-ltv-chname">' + escapeHtml(isRecording ? (item.ChannelName || 'Recorded TV') : chName) + '</span>'
            + '    </div>'
            + '    <div class="bfx-ltv-progtitle">' + escapeHtml(mainTitle) + '</div>'
            + (subLine ? '    <div class="bfx-ltv-progsub">' + escapeHtml(subLine) + '</div>' : '')
            + '  </div>'
            + '</div>';
    }

    function getFilteredLiveTvChannels(channels, rawFilter) {
        var q = String(rawFilter || '').trim().toLowerCase();
        if (!q) {
            return channels || [];
        }
        return (channels || []).filter(function (ch) {
            if (!ch) {
                return false;
            }
            var nm = String(ch.Name || '').toLowerCase();
            var num = String(ch.Number || ch.ChannelNumber || '').toLowerCase();
            var pr = (ch.CurrentProgram && ch.CurrentProgram.Name) ? String(ch.CurrentProgram.Name).toLowerCase() : '';
            var ep = (ch.CurrentProgram && ch.CurrentProgram.EpisodeTitle) ? String(ch.CurrentProgram.EpisodeTitle).toLowerCase() : '';
            return nm.indexOf(q) !== -1 || num.indexOf(q) !== -1 || pr.indexOf(q) !== -1 || ep.indexOf(q) !== -1;
        });
    }

    var EPG_WINDOW_MINUTES = 180;

    function getLiveTvEpgWindowBounds() {
        var offsetMins = (state.liveTvUi && typeof state.liveTvUi.epgOffsetMins === 'number') ? state.liveTvUi.epgOffsetMins : 0;
        var halfHourMs = 30 * 60000;
        var baseStartMs = Math.floor(Date.now() / halfHourMs) * halfHourMs;
        var startMs = baseStartMs + (offsetMins * 60000);
        var endMs = startMs + (EPG_WINDOW_MINUTES * 60000);
        return {
            startMs: startMs,
            endMs: endMs,
            offsetMins: offsetMins
        };
    }

    function ensureLiveTvEpgLoaded(forceRefresh) {
        if (!(typeof isLiveTvEnabledForCurrentProfile === 'function' && isLiveTvEnabledForCurrentProfile())) {
            return null;
        }
        var auth = getJellyfinAuthContext();
        if (!auth || !auth.userId || !auth.token) {
            return null;
        }
        var bounds = getLiveTvEpgWindowBounds();
        var winKey = normalizeGuid(auth.userId) + ':' + bounds.startMs + ':' + bounds.endMs;
        var existing = state.liveTvEpg;
        if (existing && existing.winKey === winKey && !forceRefresh) {
            if (existing.loading) {
                return existing;
            }
            if (existing.loaded && (Date.now() - (Number(existing.ts) || 0)) < 90000) {
                return existing;
            }
        }

        var entry = {
            winKey: winKey,
            userId: auth.userId,
            startMs: bounds.startMs,
            endMs: bounds.endMs,
            loading: true,
            loaded: false,
            ts: 0,
            programs: [],
            byChannel: {},
            timersByProgramId: {}
        };
        state.liveTvEpg = entry;

        var uid = encodeURIComponent(auth.userId);
        var startIso = encodeURIComponent(new Date(bounds.startMs).toISOString());
        var endIso = encodeURIComponent(new Date(bounds.endMs).toISOString());
        var pProgs = apiFetch('/LiveTv/Programs?userId=' + uid + '&MaxStartDate=' + endIso + '&MinEndDate=' + startIso + '&EnableImages=true&EnableUserData=true&Fields=Overview,ChannelInfo&Limit=1200')
            .catch(function () { return { Items: [] }; });
        var pTimers = apiFetch('/LiveTv/Timers')
            .catch(function () { return { Items: [] }; });

        Promise.all([pProgs, pTimers]).then(function (resArr) {
            if (state.liveTvEpg !== entry) {
                return;
            }
            var rawProgs = (resArr[0] && Array.isArray(resArr[0].Items)) ? resArr[0].Items : [];
            var rawTimers = (resArr[1] && Array.isArray(resArr[1].Items)) ? resArr[1].Items : [];
            var timerMap = {};
            rawTimers.forEach(function (tm) {
                if (tm && tm.Id && tm.ProgramId && String(tm.Status || '').toLowerCase() !== 'cancelled') {
                    timerMap[normalizeGuid(tm.ProgramId)] = String(tm.Id);
                }
            });
            var byCh = {};
            rawProgs.forEach(function (pr) {
                if (!pr || !pr.Id || !pr.ChannelId) {
                    return;
                }
                var normPid = normalizeGuid(pr.Id);
                if (!pr.TimerId && timerMap[normPid]) {
                    pr.TimerId = timerMap[normPid];
                }
                var chKey = normalizeGuid(pr.ChannelId);
                if (!byCh[chKey]) {
                    byCh[chKey] = [];
                }
                byCh[chKey].push(pr);
            });
            Object.keys(byCh).forEach(function (ck) {
                byCh[ck].sort(function (a, b) {
                    return (Date.parse(a.StartDate || '') || 0) - (Date.parse(b.StartDate || '') || 0);
                });
            });

            entry.programs = rawProgs;
            entry.byChannel = byCh;
            entry.timersByProgramId = timerMap;
            entry.loading = false;
            entry.loaded = true;
            entry.ts = Date.now();

            if (document.getElementById('streamflix-cinema-hub') && state.activeCategory === 'livetv' && state.liveTvUi && state.liveTvUi.tab === 'guide') {
                renderCinemaHubContents();
            }
        }).catch(function () {
            if (state.liveTvEpg === entry) {
                entry.loading = false;
                entry.loaded = true;
                entry.ts = Date.now();
                if (document.getElementById('streamflix-cinema-hub') && state.activeCategory === 'livetv' && state.liveTvUi && state.liveTvUi.tab === 'guide') {
                    renderCinemaHubContents();
                }
            }
        });

        return entry;
    }

    function buildLiveTvEpgGridHtml(channels, filterQ) {
        var epg = ensureLiveTvEpgLoaded(false);
        var bounds = getLiveTvEpgWindowBounds();
        var startMs = bounds.startMs;
        var endMs = bounds.endMs;
        var spanMs = Math.max(1, endMs - startMs);
        var nowMs = Date.now();
        var nowInWindow = nowMs >= startMs && nowMs <= endMs;
        var nowPct = nowInWindow ? Math.min(100, Math.max(0, ((nowMs - startMs) / spanMs) * 100)) : -1;

        var fmtSlot = function (ms) {
            try {
                return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
            } catch (eT) {
                return '';
            }
        };
        var dateLabel = '';
        try {
            dateLabel = new Date(startMs).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
        } catch (eD) {}

        var slotsHtml = '';
        var slotCount = EPG_WINDOW_MINUTES / 30;
        for (var si = 0; si < slotCount; si++) {
            var slotMs = startMs + (si * 30 * 60000);
            slotsHtml += '<div class="bfx-epg-slot-lbl" style="width:' + (100 / slotCount).toFixed(4) + '%;">' + escapeHtml(fmtSlot(slotMs)) + '</div>';
        }

        var visibleChannels = getFilteredLiveTvChannels(channels, filterQ).slice(0, 80);
        if (!visibleChannels.length) {
            return buildEmptyStateHtml('search', 'No channels matching “' + filterQ + '”', 'Clear the channel filter above to view the full TV Guide timeline.');
        }

        var bodyRowsHtml = '';
        if (!epg || (epg.loading && !epg.loaded)) {
            bodyRowsHtml = '<div class="streamflix-filter-loading"><div class="streamflix-spinner-ring"></div><span>Loading 3-hour TV Guide lineup…</span></div>';
        } else {
            bodyRowsHtml = visibleChannels.map(function (ch) {
                var chKey = normalizeGuid(ch.Id);
                var chNum = String(ch.Number || ch.ChannelNumber || '').trim();
                var chName = String(ch.Name || 'Channel');
                var logoUrl = (ch.ImageTags && ch.ImageTags.Primary)
                    ? (apiBase() + '/Items/' + encodeURIComponent(ch.Id) + '/Images/Primary?maxWidth=120&quality=88')
                    : '';
                var progs = (epg.byChannel && epg.byChannel[chKey]) ? epg.byChannel[chKey] : [];
                if (!progs.length && ch.CurrentProgram && ch.CurrentProgram.Id) {
                    progs = [ch.CurrentProgram];
                }

                var blocksHtml = '';
                if (!progs.length) {
                    blocksHtml = '<div class="bfx-epg-prog is-empty" data-epg-tune-ch="' + escapeHtml(ch.Id) + '" style="left:0%;width:100%;" role="button" tabindex="0" title="Watch ' + escapeHtml(chName) + ' Live">'
                        + '<span class="bfx-epg-prog-title">' + escapeHtml(chName) + ' · Live Stream</span>'
                        + '<span class="bfx-epg-prog-sub">No EPG program data in this window — click to watch live</span>'
                        + '</div>';
                } else {
                    blocksHtml = progs.map(function (pr) {
                        var pStart = Date.parse(pr.StartDate || '');
                        var pEnd = Date.parse(pr.EndDate || '');
                        if (isNaN(pStart) || isNaN(pEnd) || pEnd <= startMs || pStart >= endMs || pEnd <= pStart) {
                            return '';
                        }
                        var clampedStart = Math.max(startMs, pStart);
                        var clampedEnd = Math.min(endMs, pEnd);
                        var leftPct = ((clampedStart - startMs) / spanMs) * 100;
                        var widthPct = Math.max(2.2, ((clampedEnd - clampedStart) / spanMs) * 100);
                        if (leftPct + widthPct > 100) {
                            widthPct = Math.max(1.5, 100 - leftPct);
                        }
                        var airing = nowMs >= pStart && nowMs < pEnd;
                        var hasTimer = Boolean(pr.TimerId || (epg.timersByProgramId && epg.timersByProgramId[normalizeGuid(pr.Id)]));
                        var timeStr = fmtSlot(pStart) + ' – ' + fmtSlot(pEnd);
                        var subParts = [pr.EpisodeTitle || '', timeStr].filter(Boolean).join(' · ');
                        return ''
                            + '<div class="bfx-epg-prog' + (airing ? ' is-airing' : '') + (hasTimer ? ' has-timer' : '') + '" data-item-id="' + escapeHtml(pr.Id) + '" style="left:' + leftPct.toFixed(3) + '%;width:' + widthPct.toFixed(3) + '%;" role="button" tabindex="0" title="' + escapeHtml((pr.Name || 'Program') + ' (' + timeStr + ')') + '">'
                            + '  <div class="bfx-epg-prog-top">'
                            + (airing ? '<span class="bfx-ltv-live-dot"></span>' : '')
                            + (hasTimer ? '<span class="bfx-epg-rec-badge" title="Recording scheduled">REC</span>' : '')
                            + '    <span class="bfx-epg-prog-title">' + escapeHtml(pr.Name || 'Program') + '</span>'
                            + '  </div>'
                            + '  <div class="bfx-epg-prog-sub">' + escapeHtml(subParts) + '</div>'
                            + '</div>';
                    }).join('');
                }

                return ''
                    + '<div class="bfx-epg-row">'
                    + '  <button type="button" class="bfx-epg-ch-cell" data-epg-tune-ch="' + escapeHtml(ch.Id) + '" title="Watch ' + escapeHtml((chNum ? 'CH ' + chNum + ' ' : '') + chName) + ' Live">'
                    + (logoUrl
                        ? '    <img class="bfx-epg-ch-logo" loading="lazy" src="' + escapeHtml(logoUrl) + '" alt="" />'
                        : '    <span class="bfx-epg-ch-fallback">' + icon('tv') + '</span>')
                    + '    <span class="bfx-epg-ch-meta">'
                    + (chNum ? '      <span class="bfx-epg-ch-num">CH ' + escapeHtml(chNum) + '</span>' : '')
                    + '      <span class="bfx-epg-ch-name">' + escapeHtml(chName) + '</span>'
                    + '    </span>'
                    + '  </button>'
                    + '  <div class="bfx-epg-track">'
                    + (nowPct >= 0 ? '    <div class="bfx-epg-now-line" style="left:' + nowPct.toFixed(3) + '%;" aria-hidden="true"></div>' : '')
                    + blocksHtml
                    + '  </div>'
                    + '</div>';
            }).join('');
        }

        return ''
            + '<div class="bfx-epg-wrap" id="bfx-ltv-epg-wrap">'
            + '  <div class="bfx-epg-toolbar">'
            + '    <div class="bfx-epg-window-label">' + icon('calendar') + '<span>' + escapeHtml((dateLabel ? dateLabel + ' · ' : '') + fmtSlot(startMs) + ' – ' + fmtSlot(endMs)) + '</span></div>'
            + '    <div class="bfx-epg-nav-btns">'
            + '      <button type="button" class="streamflix-ghost-btn bfx-epg-step-btn" data-epg-step="-120">' + icon('chevronLeft') + '<span>Earlier</span></button>'
            + '      <button type="button" class="streamflix-ghost-btn bfx-epg-step-btn' + (bounds.offsetMins === 0 ? ' is-now' : '') + '" data-epg-now="1"><span>Now</span></button>'
            + '      <button type="button" class="streamflix-ghost-btn bfx-epg-step-btn" data-epg-step="120"><span>Later</span>' + icon('chevronRight') + '</button>'
            + '    </div>'
            + '  </div>'
            + '  <div class="bfx-epg-scroll">'
            + '    <div class="bfx-epg-table">'
            + '      <div class="bfx-epg-header-row">'
            + '        <div class="bfx-epg-corner">Channel</div>'
            + '        <div class="bfx-epg-ruler">'
            + slotsHtml
            + (nowPct >= 0 ? '<div class="bfx-epg-now-head" style="left:' + nowPct.toFixed(3) + '%;"><span>NOW</span></div>' : '')
            + '        </div>'
            + '      </div>'
            + bodyRowsHtml
            + '    </div>'
            + '  </div>'
            + '</div>';
    }

    function buildLiveTvContentSlotHtml(ltv) {
        var ui = state.liveTvUi || { tab: 'all', filter: '' };
        var tab = ui.tab || 'all';
        var filterQ = String(ui.filter || '').trim();
        var channels = (ltv && Array.isArray(ltv.channels)) ? ltv.channels : [];
        var onNow = (ltv && Array.isArray(ltv.onNow)) ? ltv.onNow : [];
        var recordings = (ltv && Array.isArray(ltv.recordings)) ? ltv.recordings : [];
        var favChannels = channels.filter(function (c) { return c && c.UserData && c.UserData.IsFavorite; });

        if (!ltv || (ltv.loading && !ltv.loaded)) {
            return '<div class="streamflix-filter-loading"><div class="streamflix-spinner-ring"></div><span>Tuning Live TV channels…</span></div>';
        }
        if (ltv.forbidden) {
            return buildEmptyStateHtml('lock', 'Live TV access is disabled for this profile', 'An administrator can grant Live TV access for this Jellyfin user in Dashboard → Users.');
        }
        if (channels.length === 0 && recordings.length === 0) {
            var isAdminProf = typeof isActiveProfileAdmin === 'function' && isActiveProfileAdmin();
            return '<div class="bfx-ltv-empty-wrap">'
                + buildEmptyStateHtml('tv', 'No Live TV channels configured yet', 'Connect an HDHomeRun, M3U IPTV playlist, or TV tuner in Jellyfin Dashboard → Live TV to watch live channels here.')
                + (isAdminProf
                    ? '<div class="bfx-ltv-empty-actions"><button type="button" class="streamflix-btn-primary" data-ltv-admin-setup="1">' + iconLabel('gear', 'Open Live TV Setup') + '</button></div>'
                    : '')
                + '</div>';
        }

        if (tab === 'guide') {
            return buildLiveTvEpgGridHtml(channels, filterQ);
        }

        if (tab === 'recordings') {
            var filteredRecs = filterQ
                ? recordings.filter(function (r) { return r && String(r.Name || '').toLowerCase().indexOf(filterQ.toLowerCase()) !== -1; })
                : recordings;
            if (!filteredRecs.length) {
                return buildEmptyStateHtml('film', filterQ ? ('No recordings matching “' + filterQ + '”') : 'No DVR recordings yet', 'Schedule single or series recordings from the TV Guide.');
            }
            return '<div class="bfx-ltv-grid">' + filteredRecs.map(function (r) { return buildLiveTvCardHtml(r, 'recording'); }).join('') + '</div>';
        }

        if (tab === 'onnow') {
            var airingPool = onNow.length > 0
                ? onNow
                : channels.filter(function (c) { return c && c.CurrentProgram && c.CurrentProgram.Name; });
            var filteredOnNow = filterQ
                ? airingPool.filter(function (p) {
                    var nm = String(p.Name || '').toLowerCase();
                    var cn = String(p.ChannelName || '').toLowerCase();
                    var cp = (p.CurrentProgram && p.CurrentProgram.Name) ? String(p.CurrentProgram.Name).toLowerCase() : '';
                    return nm.indexOf(filterQ.toLowerCase()) !== -1 || cn.indexOf(filterQ.toLowerCase()) !== -1 || cp.indexOf(filterQ.toLowerCase()) !== -1;
                })
                : airingPool;
            if (!filteredOnNow.length) {
                return buildEmptyStateHtml('tv', filterQ ? ('Nothing airing matching “' + filterQ + '”') : 'No EPG program guide data airing right now', 'Switch to All Channels to tune into any channel directly.');
            }
            var useProgMode = onNow.length > 0;
            return '<div class="bfx-ltv-grid">' + filteredOnNow.map(function (it) { return buildLiveTvCardHtml(it, useProgMode ? 'program' : 'channel'); }).join('') + '</div>';
        }

        if (tab === 'favorites') {
            var filteredFavs = getFilteredLiveTvChannels(favChannels, filterQ);
            if (!filteredFavs.length) {
                return buildEmptyStateHtml('plus', filterQ ? ('No favorite channels matching “' + filterQ + '”') : 'No favorite channels yet', 'Click the + button on any channel to pin it to your Favorites.');
            }
            return '<div class="bfx-ltv-grid">' + filteredFavs.map(function (c) { return buildLiveTvCardHtml(c, 'channel'); }).join('') + '</div>';
        }

        var visibleChannels = getFilteredLiveTvChannels(channels, filterQ);
        if (!visibleChannels.length) {
            return buildEmptyStateHtml('search', 'No channels matching “' + filterQ + '”', 'Try searching by channel number, call sign, or airing show.');
        }

        var outHtml = '';
        if (!filterQ && favChannels.length > 0 && favChannels.length < channels.length) {
            outHtml += ''
                + '<div class="bfx-ltv-subblock">'
                + '  <h3 class="bfx-ltv-subtitle">Favorite Channels <span class="streamflix-row-count">' + favChannels.length + '</span></h3>'
                + '  <div class="bfx-ltv-grid">' + favChannels.map(function (c) { return buildLiveTvCardHtml(c, 'channel'); }).join('') + '</div>'
                + '</div>';
        }
        outHtml += ''
            + '<div class="bfx-ltv-subblock">'
            + (favChannels.length > 0 && !filterQ ? ('  <h3 class="bfx-ltv-subtitle">All Channels <span class="streamflix-row-count">' + visibleChannels.length + '</span></h3>') : '')
            + '  <div class="bfx-ltv-grid">' + visibleChannels.map(function (c) { return buildLiveTvCardHtml(c, 'channel'); }).join('') + '</div>'
            + '</div>';
        return outHtml;
    }

    function buildLiveTvHubHtml() {
        var ltv = ensureLiveTvHubDataLoaded(false);
        if (!state.liveTvUi) {
            state.liveTvUi = { tab: 'all', filter: '' };
        }
        var channels = (ltv && Array.isArray(ltv.channels)) ? ltv.channels : [];
        var onNow = (ltv && Array.isArray(ltv.onNow)) ? ltv.onNow : [];
        var recordings = (ltv && Array.isArray(ltv.recordings)) ? ltv.recordings : [];
        var favCount = channels.filter(function (c) { return c && c.UserData && c.UserData.IsFavorite; }).length;
        var airingCount = onNow.length || channels.filter(function (c) { return c && c.CurrentProgram && c.CurrentProgram.Name; }).length;

        var tabs = [
            { id: 'all', label: 'All Channels', count: channels.length, show: true },
            { id: 'onnow', label: 'On Now', count: airingCount, show: airingCount > 0 || state.liveTvUi.tab === 'onnow' },
            { id: 'guide', label: 'TV Guide', count: 0, show: channels.length > 0 || state.liveTvUi.tab === 'guide' },
            { id: 'favorites', label: 'Favorites', count: favCount, show: favCount > 0 || state.liveTvUi.tab === 'favorites' },
            { id: 'recordings', label: 'Recordings', count: recordings.length, show: recordings.length > 0 || state.liveTvUi.tab === 'recordings' }
        ];
        if (!tabs.some(function (t) { return t.id === state.liveTvUi.tab && t.show; })) {
            state.liveTvUi.tab = 'all';
        }

        var tabsHtml = tabs.filter(function (t) { return t.show; }).map(function (t) {
            var active = state.liveTvUi.tab === t.id;
            return '<button type="button" class="streamflix-pill' + (active ? ' active' : '') + '" data-ltv-tab="' + t.id + '">'
                + escapeHtml(t.label)
                + (t.count > 0 ? (' <span class="bfx-sp-pill-cnt">' + t.count + '</span>') : '')
                + '</button>';
        }).join('');

        var filterVal = state.liveTvUi.filter || '';
        return ''
            + '<section class="streamflix-row streamflix-row-grid bfx-ltv-hub" data-row-id="livetv-hub">'
            + '  <div class="bfx-ltv-header">'
            + '    <div class="bfx-ltv-head-left">'
            + '      <div class="bfx-ltv-title-row">'
            + '        <span class="bfx-ltv-live-pill is-lg"><span class="bfx-ltv-live-dot"></span>LIVE TV</span>'
            + '        <h2 class="streamflix-row-title">Channels &amp; Broadcasts' + (channels.length > 0 ? ('<span class="streamflix-row-count">' + channels.length + '</span>') : '') + '</h2>'
            + '      </div>'
            + '      <div class="streamflix-FilterPills bfx-ltv-subpills" role="tablist" aria-label="Live TV views">' + tabsHtml + '</div>'
            + '    </div>'
            + '    <div class="bfx-ltv-head-right">'
            + (channels.length > 0 || recordings.length > 0
                ? ('      <div class="streamflix-search-box bfx-ltv-filter-box' + (filterVal ? ' has-value' : '') + '">'
                    + '        <span class="streamflix-search-icon">' + icon('search') + '</span>'
                    + '        <input type="search" id="bfx-ltv-filter-input" class="streamflix-search-input" placeholder="Channel, # or show…" autocomplete="off" spellcheck="false" aria-label="Filter Live TV channels" value="' + escapeHtml(filterVal) + '" />'
                    + '        <button type="button" id="bfx-ltv-filter-clear" class="streamflix-search-clear' + (filterVal ? ' is-visible' : '') + '" title="Clear filter" aria-label="Clear filter">' + icon('close') + '</button>'
                    + '      </div>')
                : '')
            + '      <div class="bfx-ltv-guide-btns">'
            + '        <button type="button" class="streamflix-ghost-btn bfx-ltv-guide-btn" data-ltv-route="#/livetv?tab=1" title="Open Jellyfin Full Multi-Day EPG Guide">' + icon('calendar') + '<span>Full EPG</span></button>'
            + '        <button type="button" class="streamflix-ghost-btn bfx-ltv-guide-btn" data-ltv-route="#/livetv?tab=4" title="Open DVR Schedule &amp; Timers">' + icon('clock') + '<span>Schedule</span></button>'
            + '        <button type="button" class="streamflix-ghost-btn bfx-ltv-refresh-btn" data-ltv-refresh="1" title="Refresh Live TV program guide" aria-label="Refresh Live TV">' + icon('refresh') + '</button>'
            + '      </div>'
            + '    </div>'
            + '  </div>'
            + '  <div id="bfx-ltv-content-slot">' + buildLiveTvContentSlotHtml(ltv) + '</div>'
            + '</section>';
    }

    function bindLiveTvHubInteractive(rowsScope) {
        if (!rowsScope) {
            return;
        }
        var hubSec = rowsScope.querySelector('.bfx-ltv-hub');
        if (!hubSec) {
            return;
        }
        Array.prototype.forEach.call(hubSec.querySelectorAll('[data-ltv-tab]'), function (btn) {
            if (btn.__bfxBound) { return; }
            btn.__bfxBound = true;
            btn.addEventListener('click', function () {
                if (!state.liveTvUi) { state.liveTvUi = { tab: 'all', filter: '' }; }
                state.liveTvUi.tab = btn.getAttribute('data-ltv-tab') || 'all';
                renderCinemaHubContents();
            });
        });

        Array.prototype.forEach.call(hubSec.querySelectorAll('[data-ltv-route]'), function (btn) {
            if (btn.__bfxBound) { return; }
            btn.__bfxBound = true;
            btn.addEventListener('click', function () {
                var baseHash = btn.getAttribute('data-ltv-route') || '#/livetv?tab=1';
                var sid = resolveKnownServerId();
                window.location.hash = baseHash + (sid ? ('&serverId=' + encodeURIComponent(sid)) : '');
            });
        });

        var refreshBtn = hubSec.querySelector('[data-ltv-refresh]');
        if (refreshBtn && !refreshBtn.__bfxBound) {
            refreshBtn.__bfxBound = true;
            refreshBtn.addEventListener('click', function () {
                ensureLiveTvHubDataLoaded(true);
                if (state.liveTvUi && state.liveTvUi.tab === 'guide') {
                    ensureLiveTvEpgLoaded(true);
                }
                renderCinemaHubContents();
            });
        }

        var bindSlotExtra = function (slotEl) {
            if (!slotEl) { return; }
            var setupBtn = slotEl.querySelector('[data-ltv-admin-setup]');
            if (setupBtn && !setupBtn.__bfxBound) {
                setupBtn.__bfxBound = true;
                setupBtn.addEventListener('click', function () {
                    if (typeof openStreamFlixAdminRoute === 'function') {
                        openStreamFlixAdminRoute('#/dashboard/livetv');
                    } else {
                        window.location.hash = '#/dashboard/livetv';
                    }
                });
            }
            Array.prototype.forEach.call(slotEl.querySelectorAll('[data-epg-step]'), function (sBtn) {
                if (sBtn.__bfxBound) { return; }
                sBtn.__bfxBound = true;
                sBtn.addEventListener('click', function () {
                    if (!state.liveTvUi) { state.liveTvUi = { tab: 'guide', filter: '', epgOffsetMins: 0 }; }
                    var delta = parseInt(sBtn.getAttribute('data-epg-step'), 10) || 0;
                    var nextOff = Math.max(-720, Math.min(2880, (Number(state.liveTvUi.epgOffsetMins) || 0) + delta));
                    state.liveTvUi.epgOffsetMins = nextOff;
                    renderCinemaHubContents();
                });
            });
            var nowBtn = slotEl.querySelector('[data-epg-now]');
            if (nowBtn && !nowBtn.__bfxBound) {
                nowBtn.__bfxBound = true;
                nowBtn.addEventListener('click', function () {
                    if (!state.liveTvUi) { state.liveTvUi = { tab: 'guide', filter: '', epgOffsetMins: 0 }; }
                    state.liveTvUi.epgOffsetMins = 0;
                    renderCinemaHubContents();
                });
            }
            Array.prototype.forEach.call(slotEl.querySelectorAll('[data-epg-tune-ch]'), function (chEl) {
                if (chEl.__bfxBound) { return; }
                chEl.__bfxBound = true;
                var tuneNow = function (ev) {
                    ev.preventDefault();
                    ev.stopPropagation();
                    var cid = chEl.getAttribute('data-epg-tune-ch');
                    var chItem = findCachedItemById(cid) || { Id: cid, Type: 'TvChannel' };
                    navigateOrPlayItem(chItem);
                };
                chEl.addEventListener('click', tuneNow);
                chEl.addEventListener('keydown', function (ev) {
                    if (ev.key === 'Enter' || ev.key === ' ') {
                        tuneNow(ev);
                    }
                });
            });
        };

        var slotEl = hubSec.querySelector('#bfx-ltv-content-slot');
        bindSlotExtra(slotEl);

        var filterInput = hubSec.querySelector('#bfx-ltv-filter-input');
        var filterClear = hubSec.querySelector('#bfx-ltv-filter-clear');
        var filterBox = hubSec.querySelector('.bfx-ltv-filter-box');
        var refreshFilterSlotInPlace = function () {
            var val = filterInput ? filterInput.value : '';
            if (!state.liveTvUi) { state.liveTvUi = { tab: 'all', filter: '' }; }
            state.liveTvUi.filter = val;
            if (filterBox) { filterBox.classList.toggle('has-value', Boolean(val)); }
            if (filterClear) { filterClear.classList.toggle('is-visible', Boolean(val)); }
            var curSlot = hubSec.querySelector('#bfx-ltv-content-slot');
            if (curSlot) {
                curSlot.innerHTML = buildLiveTvContentSlotHtml(state.liveTvData);
                bindSlotExtra(curSlot);
                bindInteractiveCardsInContainer(curSlot, null, null);
            }
        };
        if (filterInput && !filterInput.__bfxBound) {
            filterInput.__bfxBound = true;
            filterInput.addEventListener('input', refreshFilterSlotInPlace);
            filterInput.addEventListener('keydown', function (ev) {
                if (ev.key === 'Escape' && filterInput.value) {
                    ev.preventDefault();
                    ev.stopPropagation();
                    filterInput.value = '';
                    refreshFilterSlotInPlace();
                }
            });
        }
        if (filterClear && !filterClear.__bfxBound) {
            filterClear.__bfxBound = true;
            filterClear.addEventListener('click', function () {
                if (filterInput) {
                    filterInput.value = '';
                    try { filterInput.focus(); } catch (eF) {}
                }
                refreshFilterSlotInPlace();
            });
        }
    }

    function renderCinemaHubContents() {
        var hub = document.getElementById('streamflix-cinema-hub');
        if (!hub) {
            return;
        }

        var d = state.hubData;
        var profileName = (state.activeProfile && state.activeProfile.name) || 'You';
        var cat = state.activeCategory || 'all';
        var searchPageOn = typeof isSearchPageActive === 'function'
            ? isSearchPageActive()
            : Boolean(state.mobileSearchOpen || state.searchQuery);
        var bf = (!searchPageOn && state.browseFilter) ? state.browseFilter : null;
        var lb = (!searchPageOn && !bf && state.libraryBrowser && state.libraryBrowser.active) ? state.libraryBrowser : null;
        if (!lb) {
            disconnectLibraryBrowserObserver();
        }

        document.body.classList.toggle('bfx-search-page-open', searchPageOn);
        if (searchPageOn) {
            document.body.classList.add('streamflix-hub-filtered', 'streamflix-hub-active');
            hub.classList.remove('streamflix-has-hero');
            hub.style.removeProperty('--bfx-ambient');
            syncHeroBleed(hub);
            state.heroCatKey = null;

            var existingPage = document.getElementById('streamflix-search-page');
            if (existingPage && hub.contains(existingPage)) {
                var spIn = document.getElementById('streamflix-search-page-input');
                if (spIn && document.activeElement !== spIn && spIn.value !== (state.searchQuery || '')) {
                    spIn.value = state.searchQuery || '';
                }
                var hasValNow = Boolean(state.searchQuery && String(state.searchQuery).length > 0);
                var isBusyNow = Boolean(state.searchLocalLoading || state.seerrSearchLoading);
                var spBar = existingPage.querySelector('.bfx-sp-bar');
                if (spBar) { spBar.classList.toggle('has-value', hasValNow); }
                var spSpin = document.getElementById('bfx-sp-spinner');
                if (spSpin) { spSpin.classList.toggle('is-visible', isBusyNow); }
                var spClr = document.getElementById('bfx-sp-clear-btn');
                if (spClr) { spClr.classList.toggle('is-visible', hasValNow); }
                var spTabs = document.getElementById('streamflix-search-page-tabs');
                if (spTabs) { spTabs.innerHTML = buildSearchPageTabsHtml(); }
                var spBody = document.getElementById('streamflix-search-page-body');
                if (spBody) { spBody.innerHTML = buildSearchPageBodyHtml(); }
                bindSearchPageInteractive(existingPage);
                syncMobileDockState();
                return;
            }

            hub.innerHTML = buildSearchPageShellHtml();
            if (!hub.classList.contains('streamflix-hub-ready')) {
                hub.classList.add('streamflix-hub-ready');
            }
            var mountedPage = document.getElementById('streamflix-search-page');
            var mountedInput = document.getElementById('streamflix-search-page-input');
            var mountedBar = mountedPage ? mountedPage.querySelector('.bfx-sp-bar') : null;
            var backBtn = document.getElementById('bfx-sp-back-btn');
            var clrBtn = document.getElementById('bfx-sp-clear-btn');

            if (mountedBar && mountedInput) {
                mountedBar.addEventListener('click', function (ev) {
                    if (ev.target && ev.target.closest && ev.target.closest('#bfx-sp-clear-btn')) {
                        return;
                    }
                    if (document.activeElement !== mountedInput) {
                        try { mountedInput.focus(); } catch (eBarF) {}
                    }
                });
            }
            if (backBtn) {
                backBtn.addEventListener('click', function () {
                    closeSearchPage();
                });
            }
            if (clrBtn) {
                clrBtn.addEventListener('click', function (ev) {
                    ev.preventDefault();
                    cancelPendingSearch();
                    state.searchQuery = '';
                    state.searchTypeFilter = 'all';
                    state.searchResults = null;
                    state.searchPeopleResults = null;
                    state.seerrSearchResults = null;
                    if (mountedInput) {
                        mountedInput.value = '';
                        try { mountedInput.focus(); } catch (eF) {}
                    }
                    renderCinemaHubContents();
                });
            }
            if (mountedInput) {
                mountedInput.addEventListener('focus', function () {
                    if (document.body) {
                        document.body.classList.add('bfx-mobile-search-focused');
                    }
                    syncMobileDockState();
                });
                mountedInput.addEventListener('blur', function () {
                    if (document.body) {
                        document.body.classList.remove('bfx-mobile-search-focused');
                    }
                    syncMobileDockState();
                });
                mountedInput.addEventListener('input', function () {
                    state.searchQuery = mountedInput.value;
                    state.searchGenreFilter = '';
                    if (state.searchDebounce) {
                        clearTimeout(state.searchDebounce);
                        state.searchDebounce = null;
                    }
                    previewInstantLocalSearch(state.searchQuery);
                    if ((state.searchQuery || '').trim()) {
                        state.searchDebounce = setTimeout(function () {
                            runLiveSearch(state.searchQuery);
                        }, 150);
                    }
                });
                mountedInput.addEventListener('keydown', function (ev) {
                    if (ev.key === 'Escape') {
                        ev.preventDefault();
                        closeSearchPage();
                    } else if (ev.key === 'Enter') {
                        var qTrim = String(mountedInput.value || '').trim();
                        if (qTrim.length >= 2) {
                            saveRecentSearch(qTrim);
                            if (state.searchDebounce) {
                                clearTimeout(state.searchDebounce);
                                state.searchDebounce = null;
                            }
                            runLiveSearch(qTrim);
                        }
                        if (document.body && document.body.classList.contains('bfx-phone-mode')) {
                            try { mountedInput.blur(); } catch (eBlur) {}
                        }
                    }
                });
                if (!document.querySelector('.streamflix-modal-backdrop') && !isGateOpen()) {
                    try {
                        mountedInput.focus();
                        var endPos = mountedInput.value ? mountedInput.value.length : 0;
                        if (mountedInput.setSelectionRange) {
                            mountedInput.setSelectionRange(endPos, endPos);
                        }
                    } catch (eInitFoc) {}
                }
            }
            bindSearchPageInteractive(mountedPage);
            syncMobileDockState();
            return;
        }

        document.body.classList.toggle('streamflix-hub-filtered', Boolean(state.searchQuery) || Boolean(bf) || Boolean(lb) || cat !== 'all');

        if (cat === 'livetv' && !(typeof isLiveTvEnabledForCurrentProfile === 'function' && isLiveTvEnabledForCurrentProfile())) {
            cat = 'all';
            state.activeCategory = 'all';
        }
        var pills = getConfiguredNavPills(d);
        if (cat.indexOf('lib:') === 0 && !pills.some(function (p) { return p.id === cat; })) {
            var activeLibView = findLibraryViewById(cat.slice(4));
            if (activeLibView) {
                pills.push({ id: cat, label: activeLibView.Name || 'Library', view: activeLibView, hide: false });
            } else {
                cat = 'all';
                state.activeCategory = 'all';
            }
        }

        var pillsHtml = pills.filter(function (p) { return !p.hide || cat === p.id; }).map(function (p) {
            var isActive = !state.searchQuery && !bf && cat === p.id;
            return '<button type="button" class="streamflix-pill' + (isActive ? ' active' : '') + '" data-cat-id="' + escapeHtml(p.id) + '"' + (isActive ? ' aria-current="page"' : '') + '>' + escapeHtml(p.label) + '</button>';
        }).join('');

        var canSurprise = (d.allMovies.length + d.allSeries.length) >= 2;
        var searchPlaceholder = isCurrentProfileSeerrAllowed() ? sfT('search_placeholder_req') : sfT('search_placeholder');
        var showClearBtn = Boolean(state.searchQuery || state.mobileSearchOpen);
        var subnavHtml = ''
            + '<div class="streamflix-subnav' + ((state.mobileSearchOpen || state.searchQuery) ? ' is-search-open' : '') + '">'
            + '  <nav class="streamflix-FilterPills" aria-label="Browse">' + pillsHtml + '</nav>'
            + '  <div class="streamflix-subnav-right">'
            + (canSurprise
                ? '    <button type="button" id="streamflix-surprise-btn" class="streamflix-surprise-btn" data-bfx-tip="' + escapeHtml(sfT('surprise_me')) + '" aria-label="' + escapeHtml(sfT('surprise_me')) + '">' + icon('shuffle') + '<span>' + escapeHtml(sfT('surprise_me')) + '</span></button>'
                : '')
            + '    <div class="streamflix-search-box' + (state.searchQuery ? ' has-value' : '') + '">'
            + '      <span class="streamflix-search-icon">' + icon('search') + '</span>'
            + '      <input type="search" id="streamflix-live-search-input" class="streamflix-search-input" placeholder="' + escapeHtml(searchPlaceholder) + '" autocomplete="off" spellcheck="false" aria-label="' + escapeHtml(sfT('nav_search')) + '" value="' + escapeHtml(state.searchQuery) + '" />'
            + (showClearBtn
                ? '      <button type="button" id="streamflix-search-clear-btn" class="streamflix-search-clear" title="Close search" aria-label="Close search">' + icon('close') + '</button>'
                : '      <kbd class="streamflix-search-kbd" aria-hidden="true">/</kbd>')
            + '    </div>'
            + '  </div>'
            + '</div>';

        var activeLibForCat = cat.indexOf('lib:') === 0 ? findLibraryViewById(cat.slice(4)) : null;
        var libCatEntry = activeLibForCat ? ensureLibraryCategoryLoaded(activeLibForCat) : null;

        var activeHeroItems = getActiveHeroItems();
        var showHero = !state.searchQuery && !bf && !lb && activeHeroItems.length > 0;
        var heroHtml = '<div id="streamflix-hero-billboard" style="' + (showHero ? '' : 'display:none !important;') + '"></div>';
        var top10Cards = function () {
            return d.top10Items.map(function (it, idx) { return buildTop10CardHtml(it, idx + 1); }).join('');
        };

        var kidsWorldStripHtml = (!state.searchQuery && !bf && !lb && cat === 'all' && typeof buildKidsWorldStripHtml === 'function')
            ? buildKidsWorldStripHtml(d.allMovies.concat(d.allSeries))
            : '';

        var totalMoviesCount = Math.max(d.totalMoviesCount || 0, d.allMovies.length);
        var totalSeriesCount = Math.max(d.totalSeriesCount || 0, d.allSeries.length);
        var totalColsCount = Math.max(d.totalCollectionsCount || 0, d.collectionsItems.length);

        var rowsHtml = '';
        if (state.searchQuery && (Array.isArray(state.searchResults) || Array.isArray(state.seerrSearchResults) || state.seerrSearchLoading)) {
            rowsHtml += buildSearchRowsHtml();
        } else if (lb) {
            rowsHtml += buildLibraryBrowserHtml(lb);
        } else if (bf) {
            var bfKicker = bf.kind === 'genre'
                ? 'Genre'
                : (bf.role === 'Director' ? 'Directed by' : 'Featuring');
            rowsHtml += ''
                + '<section class="streamflix-row streamflix-row-grid streamflix-filter-view" data-row-id="browse-filter">'
                + '  <div class="streamflix-filter-banner">'
                + '    <div class="streamflix-filter-banner-copy">'
                + '      <span class="streamflix-filter-kicker">' + escapeHtml(bfKicker) + '</span>'
                + '      <h2 class="streamflix-row-title">' + escapeHtml(bf.name) + (!bf.loading ? '<span class="streamflix-row-count">' + bf.items.length + '</span>' : '') + '</h2>'
                + '    </div>'
                + '    <button type="button" class="streamflix-ghost-btn streamflix-filter-clear-btn" id="streamflix-clear-browse-filter">' + icon('chevronLeft') + '<span>Back to Browse</span></button>'
                + '  </div>'
                + (bf.loading
                    ? '  <div class="streamflix-filter-loading"><div class="streamflix-spinner-ring"></div><span>Finding titles…</span></div>'
                    : (bf.items.length > 0
                        ? '  <div class="streamflix-grid">' + bf.items.map(buildPosterCardHtml).join('') + '</div>'
                        : buildEmptyStateHtml('film', 'No titles found for “' + bf.name + '”', 'Try another genre, cast member, or category.')))
                + '</section>';
        } else if (cat.indexOf('lib:') === 0 && activeLibForCat) {
            if (!libCatEntry || libCatEntry.loading) {
                rowsHtml += '<div class="streamflix-filter-loading"><div class="streamflix-spinner-ring"></div><span>Loading ' + escapeHtml(activeLibForCat.Name || 'library') + '…</span></div>';
            } else if (libCatEntry.items.length === 0) {
                rowsHtml += buildEmptyStateHtml('film', 'Nothing in ' + (activeLibForCat.Name || 'this library') + ' yet', 'Titles added to this Jellyfin library will appear here automatically.');
            } else {
                var libTitle = activeLibForCat.Name || 'Library';
                var libTotal = Math.max(libCatEntry.totalCount || 0, libCatEntry.recentItems.length);
                if (libCatEntry.recentItems.length > 0) {
                    rowsHtml += buildRowHtml('lib-recent-' + activeLibForCat.Id, rowTitle('Recently Added in ' + libTitle), libCatEntry.recentItems.slice(0, 20).map(buildPosterCardHtml).join(''));
                }
                if (libCatEntry.topRatedItems.length >= 4) {
                    rowsHtml += buildRowHtml('lib-rated-' + activeLibForCat.Id, rowTitle('Top Rated in ' + libTitle), libCatEntry.topRatedItems.map(buildPosterCardHtml).join(''));
                }
                rowsHtml += buildGenreCollectionRowsHtml(libCatEntry.items);
                var libHdrBtn = buildBrowseCatalogBtnHtml('lib:' + activeLibForCat.Id, libTitle, activeLibForCat.Id, libCatEntry.itemTypes, libTotal, false);
                var libFooter = libTotal > libCatEntry.recentItems.length
                    ? ('<div class="bfx-grid-more-banner"><span>Showing the ' + libCatEntry.recentItems.length + ' most recently added of <strong>' + libTotal + '</strong> titles.</span>'
                        + buildBrowseCatalogBtnHtml('lib:' + activeLibForCat.Id, libTitle, activeLibForCat.Id, libCatEntry.itemTypes, libTotal, true) + '</div>')
                    : '';
                rowsHtml += buildGridSectionHtml('lib-all-' + activeLibForCat.Id, rowTitle('All ' + libTitle, libTotal), libCatEntry.recentItems, {
                    actionHtml: libHdrBtn,
                    footerHtml: libFooter
                });
            }
        } else if (cat === 'movies') {
            if (d.recentMovies.length > 0) {
                rowsHtml += buildRowHtml('movies-recent', rowTitle('New on ' + getBrandName()), d.recentMovies.map(buildPosterCardHtml).join(''));
            }
            rowsHtml += smartRowsHtml(['smart-acclaimed-movies', 'smart-short', 'smart-decade', 'smart-family']);
            rowsHtml += buildGenreCollectionRowsHtml(d.allMovies);
            if (d.allMovies.length > 0) {
                var movHdrBtn = buildBrowseCatalogBtnHtml('movies', 'All Movies', '', 'Movie', totalMoviesCount, false);
                var movFooter = totalMoviesCount > d.allMovies.length
                    ? ('<div class="bfx-grid-more-banner"><span>Showing the ' + d.allMovies.length + ' most recently added of <strong>' + totalMoviesCount + '</strong> movies.</span>'
                        + buildBrowseCatalogBtnHtml('movies', 'All Movies', '', 'Movie', totalMoviesCount, true) + '</div>')
                    : '';
                rowsHtml += buildGridSectionHtml('movies-all', rowTitle('All Movies', totalMoviesCount), d.allMovies, {
                    actionHtml: movHdrBtn,
                    footerHtml: movFooter
                });
            }
        } else if (cat === 'series') {
            if (d.nextUpItems.length > 0) {
                rowsHtml += buildRowHtml('nextup', rowTitle('Next Up'), d.nextUpItems.map(buildWideCardHtml).join(''), { className: 'streamflix-row-wide' });
            }
            if (d.recentSeries.length > 0) {
                rowsHtml += buildRowHtml('series-recent', rowTitle('New Episodes & Series'), d.recentSeries.map(buildPosterCardHtml).join(''));
            }
            rowsHtml += smartRowsHtml(['smart-binge', 'smart-acclaimed-shows']);
            rowsHtml += buildGenreCollectionRowsHtml(d.allSeries);
            if (d.allSeries.length > 0) {
                var serHdrBtn = buildBrowseCatalogBtnHtml('series', 'All Shows', '', 'Series', totalSeriesCount, false);
                var serFooter = totalSeriesCount > d.allSeries.length
                    ? ('<div class="bfx-grid-more-banner"><span>Showing the ' + d.allSeries.length + ' most recently added of <strong>' + totalSeriesCount + '</strong> shows.</span>'
                        + buildBrowseCatalogBtnHtml('series', 'All Shows', '', 'Series', totalSeriesCount, true) + '</div>')
                    : '';
                rowsHtml += buildGridSectionHtml('series-all', rowTitle('All Shows', totalSeriesCount), d.allSeries, {
                    actionHtml: serHdrBtn,
                    footerHtml: serFooter
                });
            }
        } else if (cat === 'livetv') {
            rowsHtml += buildLiveTvHubHtml();
        } else if (cat === 'collections') {
            rowsHtml += smartRowsHtml(['smart-acclaimed', 'smart-gems', 'smart-binge', 'smart-short', 'smart-decade', 'smart-family']);
            if (d.collectionsItems.length > 0) {
                var colHdrBtn = buildBrowseCatalogBtnHtml('collections', 'Collections', '', 'BoxSet', totalColsCount, false);
                rowsHtml += buildGridSectionHtml('collections-boxsets', rowTitle('Collections', totalColsCount), d.collectionsItems, {
                    actionHtml: colHdrBtn
                });
            }
            rowsHtml += buildGenreCollectionRowsHtml(d.allMovies.concat(d.allSeries));
        } else if (cat === 'mylist') {
            if (d.favoriteItems.length > 0) {
                var mlToolsOn = !(state.config && state.config.enableMyListTools === false);
                var mlFilter = mlToolsOn ? (state.myListFilter || 'all') : 'all';
                var mlFiltered = d.favoriteItems.filter(function (it) {
                    if (!it) { return false; }
                    if (mlFilter === 'movies') { return it.Type === 'Movie'; }
                    if (mlFilter === 'series') { return it.Type === 'Series'; }
                    if (mlFilter === 'unwatched') { return !(it.UserData && it.UserData.Played); }
                    return true;
                });
                var mlToolbarHtml = mlToolsOn
                    ? ('<div class="bfx-mylist-tools">'
                        + '<button type="button" class="streamflix-pill bfx-ml-pill' + (mlFilter === 'all' ? ' active' : '') + '" data-mylist-filter="all">' + escapeHtml(sfT('all')) + '</button>'
                        + '<button type="button" class="streamflix-pill bfx-ml-pill' + (mlFilter === 'movies' ? ' active' : '') + '" data-mylist-filter="movies">' + escapeHtml(sfT('nav_movies')) + '</button>'
                        + '<button type="button" class="streamflix-pill bfx-ml-pill' + (mlFilter === 'series' ? ' active' : '') + '" data-mylist-filter="series">' + escapeHtml(sfT('nav_shows')) + '</button>'
                        + '<button type="button" class="streamflix-pill bfx-ml-pill' + (mlFilter === 'unwatched' ? ' active' : '') + '" data-mylist-filter="unwatched">' + escapeHtml(sfT('unwatched')) + '</button>'
                        + (mlFiltered.length >= 2
                            ? '<button type="button" class="streamflix-ghost-btn bfx-btn-xs" data-mylist-shuffle="1">' + icon('shuffle') + '<span>' + escapeHtml(sfT('shuffle')) + '</span></button>'
                            : '')
                        + '</div>')
                    : '';
                if (mlFiltered.length > 0) {
                    rowsHtml += buildGridSectionHtml('mylist-grid', rowTitle(sfT('nav_mylist'), mlFiltered.length), mlFiltered, { actionHtml: mlToolbarHtml });
                } else {
                    rowsHtml += '<section class="streamflix-row streamflix-row-grid" data-row-id="mylist-grid">'
                        + '<div class="streamflix-row-header"><h2 class="streamflix-row-title">' + rowTitle(sfT('nav_mylist'), 0) + '</h2>' + mlToolbarHtml + '</div>'
                        + buildEmptyStateHtml('bookmark', 'No matching titles in My List', 'Switch the filter above to see all saved titles.')
                        + '</section>';
                }
            }
        } else if (cat === 'top10') {
            if (d.top10Items.length > 0) {
                rowsHtml += buildRowHtml('top10', rowTitle(getTop10RowTitle()), top10Cards(), { className: 'streamflix-row-top10' });
                rowsHtml += buildGridSectionHtml('top10-grid', rowTitle('Top 10 Lineup', d.top10Items.length), d.top10Items);
            }
        } else if (cat === 'hot') {
            ensureHotTabExtraLoaded();
            var hotEx = state.hotTabExtra || { upcomingEpisodes: [], seerrComingSoon: [] };
            var hotTab = state.hotSubTab || 'all';
            if (hotTab !== 'all' && hotTab !== 'trending' && hotTab !== 'comingsoon' && hotTab !== 'new') {
                hotTab = 'all';
                state.hotSubTab = 'all';
            }
            var sevenDaysAgo = Date.now() - (7 * 24 * 3600 * 1000);
            var addedThisWeek = dedupeMediaItems([].concat(d.recentMovies || [], d.recentSeries || [])).filter(function (it) {
                var c = it && it.DateCreated ? Date.parse(it.DateCreated) : 0;
                return c >= sevenDaysAgo;
            }).slice(0, 20);
            var upcomingCount = (Array.isArray(hotEx.upcomingEpisodes) ? hotEx.upcomingEpisodes.length : 0)
                + (Array.isArray(hotEx.seerrComingSoon) ? hotEx.seerrComingSoon.length : 0);
            var justAddedCount = (d.recentMovies ? d.recentMovies.length : 0) + (d.recentSeries ? d.recentSeries.length : 0);
            var hotSubTabs = [
                { id: 'all', label: 'All', count: 0 },
                { id: 'trending', label: 'Trending', count: d.top10Items ? d.top10Items.length : 0 },
                { id: 'comingsoon', label: 'Coming Soon', count: upcomingCount },
                { id: 'new', label: 'Just Added', count: justAddedCount }
            ];
            var hotHeaderHtml = ''
                + '<section class="streamflix-row bfx-hot-header-sec" data-row-id="hot-subnav">'
                + '  <div class="bfx-ltv-header">'
                + '    <div class="bfx-ltv-head-left">'
                + '      <div class="bfx-ltv-title-row">'
                + '        <span class="bfx-ltv-live-pill is-lg bfx-hot-pill">' + icon('flame') + '<span>NEW &amp; POPULAR</span></span>'
                + '        <h2 class="streamflix-row-title">Trending, Coming Soon &amp; Fresh Arrivals</h2>'
                + '      </div>'
                + '      <div class="streamflix-FilterPills bfx-ltv-subpills" role="tablist" aria-label="New &amp; Popular views">'
                + hotSubTabs.map(function (ht) {
                    var isAct = hotTab === ht.id;
                    return '<button type="button" class="streamflix-pill' + (isAct ? ' active' : '') + '" data-hot-subtab="' + ht.id + '">'
                        + escapeHtml(ht.label)
                        + (ht.count > 0 ? (' <span class="bfx-sp-pill-cnt">' + ht.count + '</span>') : '')
                        + '</button>';
                }).join('')
                + '      </div>'
                + '    </div>'
                + '  </div>'
                + '</section>';
            rowsHtml += hotHeaderHtml;

            if (hotTab === 'comingsoon') {
                var sortedUpcoming = (Array.isArray(hotEx.upcomingEpisodes) ? hotEx.upcomingEpisodes.slice() : []).sort(function (a, b) {
                    return (Date.parse(a.PremiereDate || '') || Number.MAX_SAFE_INTEGER) - (Date.parse(b.PremiereDate || '') || Number.MAX_SAFE_INTEGER);
                });
                if (sortedUpcoming.length > 0) {
                    rowsHtml += buildRowHtml('hot-upcoming', rowTitle('Upcoming TV Episodes', sortedUpcoming.length), sortedUpcoming.map(buildUpcomingEpisodeWideCardHtml).join(''), { className: 'streamflix-row-wide' });
                }
                if (Array.isArray(hotEx.seerrComingSoon) && hotEx.seerrComingSoon.length > 0) {
                    rowsHtml += buildRowHtml('hot-seerr-soon', rowTitle('Coming Soon · Requested via Seerr', hotEx.seerrComingSoon.length), hotEx.seerrComingSoon.map(buildSeerrCardHtml).join(''));
                }
                if (sortedUpcoming.length === 0 && (!Array.isArray(hotEx.seerrComingSoon) || hotEx.seerrComingSoon.length === 0)) {
                    rowsHtml += hotEx.loading
                        ? '<div class="streamflix-filter-loading"><div class="streamflix-spinner-ring"></div><span>Checking upcoming releases…</span></div>'
                        : buildEmptyStateHtml('calendar', 'No scheduled upcoming airings right now', 'Upcoming episodes for ongoing series in your library (and requested Seerr titles) appear here automatically.');
                }
            } else if (hotTab === 'trending') {
                if (d.top10Items.length > 0) {
                    rowsHtml += buildRowHtml('top10', rowTitle(getTop10RowTitle()), top10Cards(), { className: 'streamflix-row-top10' });
                }
                rowsHtml += smartRowsHtml(['smart-acclaimed', 'smart-gems', 'smart-binge']);
            } else if (hotTab === 'new') {
                if (addedThisWeek.length > 0) {
                    rowsHtml += buildRowHtml('hot-week', rowTitle('Added in the Last 7 Days', addedThisWeek.length), addedThisWeek.map(buildPosterCardHtml).join(''));
                }
                if (d.recentMovies.length > 0) {
                    rowsHtml += buildRowHtml('hot-movies', rowTitle('New Movies on ' + getBrandName()), d.recentMovies.map(buildPosterCardHtml).join(''));
                }
                if (d.recentSeries.length > 0) {
                    rowsHtml += buildRowHtml('hot-series', rowTitle('New Episodes & Series'), d.recentSeries.map(buildPosterCardHtml).join(''));
                }
            } else {
                if (d.top10Items.length > 0) {
                    rowsHtml += buildRowHtml('top10', rowTitle(getTop10RowTitle()), top10Cards(), { className: 'streamflix-row-top10' });
                }
                if (Array.isArray(hotEx.upcomingEpisodes) && hotEx.upcomingEpisodes.length > 0) {
                    rowsHtml += buildRowHtml('hot-upcoming', rowTitle('Coming Soon · Upcoming Episodes', hotEx.upcomingEpisodes.length), hotEx.upcomingEpisodes.map(buildUpcomingEpisodeWideCardHtml).join(''), { className: 'streamflix-row-wide' });
                }
                if (Array.isArray(hotEx.seerrComingSoon) && hotEx.seerrComingSoon.length > 0) {
                    rowsHtml += buildRowHtml('hot-seerr-soon', rowTitle('Coming Soon via Seerr', hotEx.seerrComingSoon.length), hotEx.seerrComingSoon.map(buildSeerrCardHtml).join(''));
                }
                if (addedThisWeek.length >= 3) {
                    rowsHtml += buildRowHtml('hot-week', rowTitle('Worth the Wait · Added This Week', addedThisWeek.length), addedThisWeek.map(buildPosterCardHtml).join(''));
                }
                if (d.recentMovies.length > 0) {
                    rowsHtml += buildRowHtml('hot-movies', rowTitle('New Movies on ' + getBrandName()), d.recentMovies.map(buildPosterCardHtml).join(''));
                }
                if (d.recentSeries.length > 0) {
                    rowsHtml += buildRowHtml('hot-series', rowTitle('New Episodes & Series'), d.recentSeries.map(buildPosterCardHtml).join(''));
                }
                rowsHtml += smartRowsHtml(['smart-acclaimed', 'smart-gems']);
            }
        } else if (typeof isKidsProfileActive === 'function' && isKidsProfileActive() && state.kidsWorld && state.kidsWorld !== 'all' && typeof filterItemsByKidsWorld === 'function') {
            var kwMeta = typeof getKidsWorldMeta === 'function' ? getKidsWorldMeta(state.kidsWorld) : { emoji: '🌟', label: 'Kids' };
            var kwPool = dedupeMediaItems(d.allMovies.concat(d.allSeries));
            var kwItems = filterItemsByKidsWorld(kwPool, state.kidsWorld);
            if (kwItems.length > 0) {
                rowsHtml += buildGridSectionHtml('kids-world-' + state.kidsWorld, rowTitle(kwMeta.emoji + ' ' + kwMeta.label, kwItems.length), kwItems);
            } else {
                rowsHtml += buildEmptyStateHtml('film', 'No titles in ' + kwMeta.label + ' yet', 'Tap another Kids World bubble above to keep exploring.');
            }
        } else {
            var rowPlan = getEffectiveHomeRowPlan();
            var pr = getPersonalRows() || { topPicks: [], because: [], watchAgain: [] };
            var becauseRow = function (b, idx) {
                return b ? buildRowHtml('because-' + idx, escapeHtml(sfT('row_because_watched')) + ' <span class="bfx-row-em">' + escapeHtml(b.seed.name) + '</span>', b.items.map(buildPosterCardHtml).join(''), { className: 'streamflix-row-personal' }) : '';
            };
            var resolveMyMediaCardArtUrl = function (view) {
                if (!view || !view.Id) {
                    return '';
                }
                if (view.ImageTags && view.ImageTags.Primary) {
                    return apiBase() + '/Items/' + encodeURIComponent(view.Id) + '/Images/Primary?maxWidth=640&quality=85';
                }
                if (Array.isArray(view.BackdropImageTags) && view.BackdropImageTags.length > 0) {
                    return apiBase() + '/Items/' + encodeURIComponent(view.Id) + '/Images/Backdrop/0?maxWidth=640&quality=85';
                }
                var normVid = normalizeGuid(view.Id);
                var latestList = Array.isArray(d.libraryLatest) ? d.libraryLatest : [];
                for (var li = 0; li < latestList.length; li++) {
                    if (latestList[li] && normalizeGuid(latestList[li].id) === normVid && Array.isArray(latestList[li].items) && latestList[li].items.length > 0) {
                        var sample = latestList[li].items[0];
                        return getItemBackdropUrl(sample, 640) || getItemPosterUrl(sample, 480);
                    }
                }
                return '';
            };
            var buildMyMediaCardHtml = function (view) {
                var ct = String((view && view.CollectionType) || '').toLowerCase();
                var icoName = (ct === 'tvshows' || ct === 'livetv') ? 'tv' : (ct === 'boxsets' ? 'sliders' : 'film');
                var artUrl = safeCssUrl(resolveMyMediaCardArtUrl(view));
                var bgHtml = artUrl
                    ? '<div class="bfx-mymedia-bg" style="background-image:url(\'' + artUrl + '\');"></div>'
                    : '';
                var actionAttr = '';
                if (ct === 'livetv') {
                    actionAttr = 'data-cat-link="livetv"';
                } else if (ct === 'music' || ct === 'books' || ct === 'audiobooks' || ct === 'photos' || ct === 'playlists') {
                    var srv = view.ServerId || (state.config && state.config.serverId) || '';
                    var nativeHref = '#/list.html?topParentId=' + encodeURIComponent(view.Id) + (srv ? ('&serverId=' + encodeURIComponent(srv)) : '');
                    actionAttr = 'data-native-lib-href="' + escapeHtml(nativeHref) + '"';
                } else {
                    actionAttr = 'data-cat-link="' + escapeHtml('lib:' + view.Id) + '"';
                }
                return ''
                    + '<button type="button" class="bfx-mymedia-card" data-mymedia-id="' + escapeHtml(view.Id) + '" ' + actionAttr + '>'
                    + bgHtml
                    + '  <div class="bfx-mymedia-scrim"></div>'
                    + '  <div class="bfx-mymedia-inner">'
                    + '    <span class="bfx-mymedia-badge" aria-hidden="true">' + icon(icoName) + '</span>'
                    + '    <span class="bfx-mymedia-title">' + escapeHtml(view.Name || 'Library') + '</span>'
                    + '  </div>'
                    + '</button>';
            };
            var homeRowBuilders = {
                mymedia: function () {
                    var allViews = Array.isArray(d.views) ? d.views : [];
                    if (allViews.length === 0) {
                        return '';
                    }
                    var myMediaExcludeMap = {};
                    if (d.userHomePreferences && Array.isArray(d.userHomePreferences.myMediaExcludes)) {
                        d.userHomePreferences.myMediaExcludes.forEach(function (exId) {
                            myMediaExcludeMap[normalizeGuid(exId)] = true;
                        });
                    }
                    var kidsOn = typeof isKidsProfileActive === 'function' && isKidsProfileActive();
                    var ltvAllowed = typeof isLiveTvEnabledForCurrentProfile === 'function' && isLiveTvEnabledForCurrentProfile() && !isNavBuiltInHidden('livetv');
                    var visibleMyMediaViews = allViews.filter(function (v) {
                        if (!v || !v.Id || !v.Name || myMediaExcludeMap[normalizeGuid(v.Id)]) {
                            return false;
                        }
                        var ct = String(v.CollectionType || '').toLowerCase();
                        if (ct === 'livetv' && !ltvAllowed) {
                            return false;
                        }
                        if (kidsOn && (ct === 'music' || ct === 'books' || ct === 'audiobooks' || ct === 'photos' || ct === 'playlists' || ct === 'livetv')) {
                            return false;
                        }
                        return true;
                    });
                    return visibleMyMediaViews.length > 0
                        ? buildRowHtml('mymedia', rowTitle(sfT('row_mymedia')), visibleMyMediaViews.map(buildMyMediaCardHtml).join(''), { className: 'streamflix-row-wide bfx-row-mymedia' })
                        : '';
                },
                resume: function () {
                    var canManageCw = !(state.config && state.config.enableMyListTools === false) && d.resumeItems.length >= 2;
                    return d.resumeItems.length > 0
                        ? buildRowHtml(
                            'resume',
                            rowTitle(sfT('row_continue', { name: profileName })),
                            d.resumeItems.map(function (it) { return buildWideCardHtml(it, { removable: true }); }).join(''),
                            {
                                className: 'streamflix-row-wide',
                                actionHtml: canManageCw ? ('<button type="button" class="streamflix-row-link" data-manage-resume="1">' + escapeHtml(sfT('manage')) + '</button>') : ''
                            }
                        )
                        : '';
                },
                nextup: function () {
                    return d.nextUpItems.length > 0
                        ? buildRowHtml('nextup', rowTitle(sfT('row_nextup')), d.nextUpItems.map(buildWideCardHtml).join(''), { className: 'streamflix-row-wide', link: 'series' })
                        : '';
                },
                latestmedia: function () {
                    var latestOut = '';
                    var libSlices = Array.isArray(d.libraryLatest) ? d.libraryLatest : [];
                    if (libSlices.length > 0) {
                        libSlices.forEach(function (lib) {
                            if (lib && lib.id && Array.isArray(lib.items) && lib.items.length > 0) {
                                latestOut += buildRowHtml(
                                    'latest-' + lib.id,
                                    rowTitle(sfT('row_recent_in', { name: lib.name || 'Library' })),
                                    lib.items.map(buildPosterCardHtml).join(''),
                                    { link: 'lib:' + lib.id }
                                );
                            }
                        });
                    } else {
                        var exSet = {};
                        if (d.userHomePreferences && Array.isArray(d.userHomePreferences.latestItemsExcludes)) {
                            d.userHomePreferences.latestItemsExcludes.forEach(function (exId) { exSet[normalizeGuid(exId)] = true; });
                        }
                        var anyEligibleNotExcluded = getEligibleUserLibraryViews(d).length === 0
                            || getEligibleUserLibraryViews(d).some(function (v) { return !exSet[normalizeGuid(v.Id)]; });
                        if (anyEligibleNotExcluded) {
                            if (d.recentMovies.length > 0) {
                                latestOut += buildRowHtml('movies', rowTitle(sfT('row_new_movies')), d.recentMovies.map(buildPosterCardHtml).join(''), { link: 'movies' });
                            }
                            if (d.recentSeries.length > 0) {
                                latestOut += buildRowHtml('series', rowTitle(sfT('row_new_shows')), d.recentSeries.map(buildPosterCardHtml).join(''), { link: 'series' });
                            }
                        }
                    }
                    return latestOut;
                },
                resumebook: function () {
                    var books = Array.isArray(d.resumeBookItems) ? d.resumeBookItems : [];
                    return books.length > 0
                        ? buildRowHtml('resumebook', rowTitle('Continue Reading'), books.map(buildPosterCardHtml).join(''))
                        : '';
                },
                resumeaudio: function () {
                    var audio = Array.isArray(d.resumeAudioItems) ? d.resumeAudioItems : [];
                    return audio.length > 0
                        ? buildRowHtml('resumeaudio', rowTitle('Continue Listening'), audio.map(buildPosterCardHtml).join(''))
                        : '';
                },
                activerecordings: function () {
                    if (!(typeof isLiveTvEnabledForCurrentProfile === 'function' && isLiveTvEnabledForCurrentProfile()
                        && state.liveTvData && Array.isArray(state.liveTvData.recordings))) {
                        return '';
                    }
                    var activeRecs = state.liveTvData.recordings.filter(function (r) {
                        return r && String(r.Status || '').toLowerCase() === 'inprogress';
                    });
                    return activeRecs.length > 0
                        ? buildRowHtml('activerecordings', rowTitle('Active Recordings'), activeRecs.map(function (r) { return buildWideCardHtml(r); }).join(''), { className: 'streamflix-row-wide', link: 'livetv' })
                        : '';
                },
                livetv: function () {
                    if (!(typeof isLiveTvEnabledForCurrentProfile === 'function' && isLiveTvEnabledForCurrentProfile()
                        && !isNavBuiltInHidden('livetv')
                        && state.liveTvData && state.liveTvData.loaded && Array.isArray(state.liveTvData.channels) && state.liveTvData.channels.length > 0)) {
                        return '';
                    }
                    var homeLtvPool = state.liveTvData.channels.filter(function (c) { return c && c.UserData && c.UserData.IsFavorite; });
                    if (homeLtvPool.length < 16) {
                        var seenLtv = {};
                        homeLtvPool.forEach(function (c) { seenLtv[normalizeGuid(c.Id)] = true; });
                        state.liveTvData.channels.forEach(function (c) {
                            if (homeLtvPool.length < 16 && c && !seenLtv[normalizeGuid(c.Id)]) {
                                seenLtv[normalizeGuid(c.Id)] = true;
                                homeLtvPool.push(c);
                            }
                        });
                    }
                    return homeLtvPool.length > 0
                        ? buildRowHtml('livetv-home', rowTitle(sfT('row_livetv_now')), homeLtvPool.slice(0, 16).map(function (c) { return buildLiveTvCardHtml(c, 'channel'); }).join(''), { className: 'streamflix-row-wide bfx-row-livetv', link: 'livetv' })
                        : '';
                },
                personal: function () {
                    if (!pr.topPicks.length) {
                        return '';
                    }
                    return buildRowHtml('toppicks', escapeHtml(sfT('row_top_picks', { name: profileName })), pr.topPicks.map(buildPosterCardHtml).join(''), { className: 'streamflix-row-personal' });
                },
                because: function () {
                    var bOut = becauseRow(pr.because[0], 0);
                    if (!rowPlan.isDefaultOrder) {
                        bOut += becauseRow(pr.because[1], 1);
                    }
                    return bOut;
                },
                top10: function () {
                    return d.top10Items.length > 0
                        ? buildRowHtml('top10', rowTitle(getTop10RowTitle()), top10Cards(), { className: 'streamflix-row-top10', link: 'top10' })
                        : '';
                },
                mylist: function () {
                    return d.favoriteItems.length > 0
                        ? buildRowHtml('mylist', rowTitle(sfT('nav_mylist')), d.favoriteItems.map(buildPosterCardHtml).join(''), { link: 'mylist' })
                        : '';
                },
                acclaimed: function () {
                    return smartRowsHtml(['smart-acclaimed']);
                },
                movies: function () {
                    var mOut = d.recentMovies.length > 0
                        ? buildRowHtml('movies', rowTitle(sfT('row_new_movies')), d.recentMovies.map(buildPosterCardHtml).join(''), { link: 'movies' })
                        : '';
                    if (rowPlan.isDefaultOrder && !rowPlan.hiddenMap.because) {
                        mOut += becauseRow(pr.because[1], 1);
                    }
                    return mOut;
                },
                series: function () {
                    return d.recentSeries.length > 0
                        ? buildRowHtml('series', rowTitle(sfT('row_new_shows')), d.recentSeries.map(buildPosterCardHtml).join(''), { link: 'series' })
                        : '';
                },
                gems: function () {
                    return smartRowsHtml(['smart-gems']);
                },
                collections: function () {
                    return d.collectionsItems.length > 0
                        ? buildRowHtml('collections', rowTitle(sfT('nav_collections')), d.collectionsItems.map(buildPosterCardHtml).join(''), { link: 'collections' })
                        : '';
                },
                watchagain: function () {
                    return pr.watchAgain.length > 0
                        ? buildRowHtml('watchagain', rowTitle(sfT('row_watch_again')), pr.watchAgain.map(buildPosterCardHtml).join(''))
                        : '';
                }
            };

            rowPlan.order.forEach(function (rowId) {
                if (!rowPlan.hiddenMap[rowId] && typeof homeRowBuilders[rowId] === 'function') {
                    rowsHtml += safeRenderBoundary('home-row:' + rowId, homeRowBuilders[rowId], '');
                }
            });
        }

        if (!rowsHtml && d.loaded) {
            rowsHtml = cat === 'mylist'
                ? buildEmptyStateHtml('plus', 'Your list is empty', 'Add movies and shows with the + button and they\'ll show up here.')
                : buildEmptyStateHtml('film', 'Nothing here yet', 'Titles will appear as soon as they are added to your libraries.');
        }
        if (kidsWorldStripHtml) {
            rowsHtml = kidsWorldStripHtml + rowsHtml;
        }

        var bindCategoryPills = function (scopeNode) {
            Array.prototype.forEach.call(scopeNode.querySelectorAll('[data-cat-id]'), function (btn) {
                btn.addEventListener('click', function () {
                    abortNavigationEpoch('category');
                    cancelPendingSearch();
                    disconnectLibraryBrowserObserver();
                    var pickedCat = btn.getAttribute('data-cat-id') || 'all';
                    var isPhoneMode = Boolean(document.body && document.body.classList.contains('bfx-phone-mode'));
                    if (isPhoneMode && pickedCat !== 'all' && !state.searchQuery && !state.browseFilter && !state.libraryBrowser && state.activeCategory === pickedCat) {
                        pickedCat = 'all';
                    }
                    state.activeCategory = pickedCat;
                    state.kidsWorld = 'all';
                    state.heroIndex = 0;
                    state.mobileSearchOpen = false;
                    state.searchQuery = '';
                    state.searchResults = null;
                    state.seerrSearchResults = null;
                    state.browseFilter = null;
                    state.libraryBrowser = null;
                    renderCinemaHubContents();
                });
            });
        };

        var bindRowsInteractive = function (rowsScope) {
            Array.prototype.forEach.call(rowsScope.querySelectorAll('[data-cat-link]'), function (btn) {
                btn.addEventListener('click', function () {
                    abortNavigationEpoch('category');
                    cancelPendingSearch();
                    disconnectLibraryBrowserObserver();
                    state.activeCategory = btn.getAttribute('data-cat-link') || 'all';
                    state.heroIndex = 0;
                    state.browseFilter = null;
                    state.libraryBrowser = null;
                    renderCinemaHubContents();
                    try { hub.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' }); } catch (e) {}
                });
            });
            Array.prototype.forEach.call(rowsScope.querySelectorAll('[data-native-lib-href]'), function (btn) {
                btn.addEventListener('click', function () {
                    var href = btn.getAttribute('data-native-lib-href') || '';
                    if (href) {
                        window.location.hash = href;
                    }
                });
            });
            Array.prototype.forEach.call(rowsScope.querySelectorAll('[data-open-lib-browser="1"]'), function (btn) {
                btn.addEventListener('click', function () {
                    openLibraryBrowser({
                        scopeKey: btn.getAttribute('data-lb-scope') || 'movies',
                        title: btn.getAttribute('data-lb-title') || 'Library',
                        parentId: btn.getAttribute('data-lb-parent') || '',
                        itemTypes: btn.getAttribute('data-lb-types') || 'Movie,Series'
                    });
                });
            });
            var clearBrowseFilterBtn = rowsScope.querySelector('#streamflix-clear-browse-filter');
            if (clearBrowseFilterBtn) {
                clearBrowseFilterBtn.addEventListener('click', function () {
                    state.browseFilter = null;
                    renderCinemaHubContents();
                });
            }
            if (state.libraryBrowser && state.libraryBrowser.active) {
                bindLibraryBrowserInteractive(rowsScope);
            }
            bindLiveTvHubInteractive(rowsScope);
            Array.prototype.forEach.call(rowsScope.querySelectorAll('[data-hot-subtab]'), function (hBtn) {
                if (hBtn.__bfxBound) { return; }
                hBtn.__bfxBound = true;
                hBtn.addEventListener('click', function () {
                    state.hotSubTab = hBtn.getAttribute('data-hot-subtab') || 'all';
                    renderCinemaHubContents();
                });
            });
            Array.prototype.forEach.call(rowsScope.querySelectorAll('[data-mylist-filter]'), function (mlBtn) {
                if (mlBtn.__bfxBound) { return; }
                mlBtn.__bfxBound = true;
                mlBtn.addEventListener('click', function () {
                    state.myListFilter = mlBtn.getAttribute('data-mylist-filter') || 'all';
                    renderCinemaHubContents();
                });
            });
            Array.prototype.forEach.call(rowsScope.querySelectorAll('[data-mylist-shuffle]'), function (shBtn) {
                if (shBtn.__bfxBound) { return; }
                shBtn.__bfxBound = true;
                shBtn.addEventListener('click', function () {
                    var favs = (d && Array.isArray(d.favoriteItems)) ? d.favoriteItems : [];
                    var mf = state.myListFilter || 'all';
                    var pool = favs.filter(function (it) {
                        if (!it) { return false; }
                        if (mf === 'movies') { return it.Type === 'Movie'; }
                        if (mf === 'series') { return it.Type === 'Series'; }
                        if (mf === 'unwatched') { return !(it.UserData && it.UserData.Played); }
                        return true;
                    });
                    if (pool.length > 0) {
                        var pick = pool[Math.floor(Math.random() * pool.length)];
                        openHeroDetailModal(pick, { fromSurprise: true });
                    }
                });
            });
            Array.prototype.forEach.call(rowsScope.querySelectorAll('[data-manage-resume]'), function (cwBtn) {
                if (cwBtn.__bfxBound) { return; }
                cwBtn.__bfxBound = true;
                cwBtn.addEventListener('click', function () {
                    if (typeof openManageContinueWatchingModal === 'function') {
                        openManageContinueWatchingModal();
                    }
                });
            });
            if (typeof bindKidsWorldStrip === 'function') {
                bindKidsWorldStrip(rowsScope);
            }
            bindInteractiveCardsInContainer(rowsScope, null, null);
            bindSeerrCardsInContainer(rowsScope);
        };

        var bindClearSearchBtn = function () {
            var clearSearchBtn = document.getElementById('streamflix-search-clear-btn');
            if (clearSearchBtn && !clearSearchBtn.__bfxBound) {
                clearSearchBtn.__bfxBound = true;
                clearSearchBtn.addEventListener('click', function () {
                    cancelPendingSearch();
                    state.mobileSearchOpen = false;
                    state.searchQuery = '';
                    state.searchResults = null;
                    state.seerrSearchResults = null;
                    if (document.body) {
                        document.body.classList.remove('bfx-mobile-search-focused');
                    }
                    var liveIn = document.getElementById('streamflix-live-search-input');
                    if (liveIn) {
                        liveIn.value = '';
                        try { liveIn.blur(); } catch (e) {}
                    }
                    renderCinemaHubContents();
                });
            }
        };

        // In-place update whenever search is active or focused so IME composition, mobile keyboard,
        // caret position, and Search grid scroll position are never disrupted!
        var existingSearchInput = document.getElementById('streamflix-live-search-input');
        var existingRowsEl = hub.querySelector('.streamflix-rows');
        var existingPillsNav = hub.querySelector('.streamflix-FilterPills');
        if (existingSearchInput && existingRowsEl && existingPillsNav && hub.contains(existingSearchInput)
            && (document.activeElement === existingSearchInput || Boolean(state.searchQuery) || state.mobileSearchOpen)) {
            if (document.activeElement !== existingSearchInput && existingSearchInput.value !== (state.searchQuery || '')) {
                existingSearchInput.value = state.searchQuery || '';
            }
            existingPillsNav.innerHTML = pillsHtml;
            bindCategoryPills(existingPillsNav);
            existingSearchInput.placeholder = searchPlaceholder;
            var sBox = existingSearchInput.closest ? existingSearchInput.closest('.streamflix-search-box') : null;
            if (sBox) {
                sBox.classList.toggle('has-value', Boolean(state.searchQuery));
                var oldClr = sBox.querySelector('#streamflix-search-clear-btn');
                var oldKbd = sBox.querySelector('.streamflix-search-kbd');
                if (showClearBtn && !oldClr) {
                    if (oldKbd && oldKbd.parentNode) { oldKbd.parentNode.removeChild(oldKbd); }
                    existingSearchInput.insertAdjacentHTML('afterend', '<button type="button" id="streamflix-search-clear-btn" class="streamflix-search-clear" title="Close search" aria-label="Close search">' + icon('close') + '</button>');
                    bindClearSearchBtn();
                } else if (!showClearBtn && !oldKbd) {
                    if (oldClr && oldClr.parentNode) { oldClr.parentNode.removeChild(oldClr); }
                    existingSearchInput.insertAdjacentHTML('afterend', '<kbd class="streamflix-search-kbd" aria-hidden="true">/</kbd>');
                }
            }
            var curHeroEl = document.getElementById('streamflix-hero-billboard');
            if (curHeroEl) {
                curHeroEl.style.display = showHero ? 'flex' : 'none';
            } else if (showHero) {
                existingRowsEl.insertAdjacentHTML('beforebegin', '<div id="streamflix-hero-billboard"></div>');
            }
            state.heroCatKey = showHero ? cat : null;
            if (!showHero) {
                hub.style.removeProperty('--bfx-ambient');
            }
            hub.classList.toggle('streamflix-has-hero', showHero);
            document.body.classList.add('streamflix-hub-active');
            syncHeroBleed(hub);
            if (showHero) {
                renderHeroSlide();
                if (!state.heroTimer) {
                    restartHeroTimer();
                }
            }
            existingRowsEl.innerHTML = rowsHtml;
            bindRowsInteractive(existingRowsEl);
            syncMobileDockState();
            return;
        }

        var prevHero = document.getElementById('streamflix-hero-billboard');
        var keepHero = showHero && prevHero && prevHero.parentNode === hub && state.heroCatKey === cat
            && Boolean(prevHero.querySelector('.streamflix-hero-bg-stack'));
        if (keepHero) {
            // Swap everything around the billboard so the hero doesn't flash on re-render
            Array.prototype.slice.call(hub.children).forEach(function (child) {
                if (child !== prevHero) {
                    hub.removeChild(child);
                }
            });
            prevHero.insertAdjacentHTML('beforebegin', subnavHtml);
            prevHero.insertAdjacentHTML('afterend', '<div class="streamflix-rows">' + rowsHtml + '</div>');
        } else {
            hub.innerHTML = subnavHtml + heroHtml + '<div class="streamflix-rows">' + rowsHtml + '</div>';
        }
        state.heroCatKey = showHero ? cat : null;
        if (!showHero) {
            hub.style.removeProperty('--bfx-ambient');
        }
        hub.classList.toggle('streamflix-has-hero', showHero);
        // The StreamFlix hub replaces Jellyfin's stock home sections (My Media, Continue Watching, Recently Added…)
        document.body.classList.add('streamflix-hub-active');
        syncHeroBleed(hub);
        if (window.requestAnimationFrame) {
            window.requestAnimationFrame(function () { syncHeroBleed(hub); });
        }

        if (!hub.classList.contains('streamflix-hub-ready')) {
            hub.classList.add('streamflix-hub-ready');
        }

        if (showHero) {
            renderHeroSlide();
            if (!keepHero || !state.heroTimer) {
                restartHeroTimer();
            }
        }

        bindCategoryPills(hub);

        var surpriseBtn = document.getElementById('streamflix-surprise-btn');
        if (surpriseBtn) {
            surpriseBtn.addEventListener('click', function () {
                triggerSurpriseMe();
            });
        }

        // Bind Live Search Input & Clear Button (with compact tap-to-expand support on phones)
        var searchInput = document.getElementById('streamflix-live-search-input');
        var searchBoxEl = hub.querySelector('.streamflix-search-box');
        var subnavEl = hub.querySelector('.streamflix-subnav');
        if (searchBoxEl && searchInput) {
            searchBoxEl.addEventListener('click', function (ev) {
                if (ev.target && ev.target.closest && ev.target.closest('#streamflix-search-clear-btn')) {
                    return;
                }
                if (document.body && document.body.classList.contains('bfx-phone-mode')) {
                    ev.preventDefault();
                    openSearchPage('', true);
                    return;
                }
                if (subnavEl) {
                    subnavEl.classList.add('is-search-open');
                }
                if (document.activeElement !== searchInput) {
                    try { searchInput.focus(); } catch (e) {}
                }
            });
            searchInput.addEventListener('focus', function () {
                if (document.body && document.body.classList.contains('bfx-phone-mode')) {
                    openSearchPage('', true);
                    return;
                }
                if (subnavEl) {
                    subnavEl.classList.add('is-search-open');
                }
                syncMobileDockState();
            });
            searchInput.addEventListener('blur', function () {
                if (subnavEl && !searchInput.value && !state.mobileSearchOpen) {
                    subnavEl.classList.remove('is-search-open');
                }
                syncMobileDockState();
            });
        }
        if (searchInput) {
            searchInput.addEventListener('input', function () {
                var val = searchInput.value;
                state.searchQuery = val;
                if (state.searchDebounce) {
                    clearTimeout(state.searchDebounce);
                    state.searchDebounce = null;
                }
                if ((val || '').trim()) {
                    state.mobileSearchOpen = true;
                    previewInstantLocalSearch(val);
                    state.searchDebounce = setTimeout(function () {
                        runLiveSearch(state.searchQuery);
                    }, 150);
                } else {
                    previewInstantLocalSearch('');
                }
            });
            searchInput.addEventListener('keydown', function (ev) {
                if (ev.key === 'Escape' && (state.searchQuery || state.mobileSearchOpen)) {
                    ev.preventDefault();
                    closeSearchPage();
                }
            });
        }

        bindClearSearchBtn();
        var newRowsEl = hub.querySelector('.streamflix-rows') || hub;
        bindRowsInteractive(newRowsEl);
        syncMobileDockState();
    }

    function stepHeroSlide(delta) {
        var slides = getActiveHeroItems();
        if (!slides || slides.length <= 1) {
            return;
        }
        state.heroIndex = (state.heroIndex + delta + slides.length * 10) % slides.length;
        resetHeroSlideTimelineState();
        renderHeroSlide();
        restartHeroTimer(true);
    }

    function renderHeroSlide() {
        var hero = document.getElementById('streamflix-hero-billboard');
        var heroItems = getActiveHeroItems();
        if (!hero || !heroItems.length) {
            if (hero) {
                hero.style.display = 'none';
            }
            return;
        }
        hero.style.display = 'flex';
        hero.style.backgroundImage = 'none';

        var prevFocusKey = '';
        var curActive = document.activeElement;
        if (curActive && hero.contains(curActive)) {
            if (curActive.id === 'streamflix-hero-play-btn') {
                prevFocusKey = 'play';
            } else if (curActive.id === 'streamflix-hero-info-btn') {
                prevFocusKey = 'info';
            } else if (curActive.id === 'streamflix-hero-fav-btn') {
                prevFocusKey = 'fav';
            } else if (curActive.classList && curActive.classList.contains('prev')) {
                prevFocusKey = 'prev';
            } else if (curActive.classList && curActive.classList.contains('next')) {
                prevFocusKey = 'next';
            } else if (curActive.classList && curActive.classList.contains('streamflix-hero-dot')) {
                prevFocusKey = 'dot';
            }
        }

        // Persistent layers: background stack (crossfades), content slot and slide navigation
        var bgStack = hero.querySelector('.streamflix-hero-bg-stack');
        if (!bgStack) {
            hero.innerHTML = ''
                + '<div class="streamflix-hero-bg-stack" aria-hidden="true"></div>'
                + '<div class="streamflix-hero-content-slot"></div>'
                + '<div class="streamflix-hero-nav">'
                + '  <button type="button" class="streamflix-hero-arrow prev" aria-label="Previous featured title" title="Previous featured title">' + icon('chevronLeft') + '</button>'
                + '  <div class="streamflix-hero-dots"></div>'
                + '  <button type="button" class="streamflix-hero-arrow next" aria-label="Next featured title" title="Next featured title">' + icon('chevronRight') + '</button>'
                + '</div>';
            bgStack = hero.querySelector('.streamflix-hero-bg-stack');
            var prevBtn = hero.querySelector('.streamflix-hero-arrow.prev');
            var nextBtn = hero.querySelector('.streamflix-hero-arrow.next');
            if (prevBtn) {
                prevBtn.addEventListener('click', function () { stepHeroSlide(-1); });
            }
            if (nextBtn) {
                nextBtn.addEventListener('click', function () { stepHeroSlide(1); });
            }
            state.heroPaused = false;
            // Touch swipe left/right on phones & tablets to flip hero slides
            var touchStartX = 0;
            var touchStartY = 0;
            var touchTracking = false;
            hero.addEventListener('touchstart', function (ev) {
                if (!ev.touches || ev.touches.length !== 1) {
                    touchTracking = false;
                    return;
                }
                if (ev.target && ev.target.closest && ev.target.closest('button, a, input')) {
                    touchTracking = false;
                    return;
                }
                touchStartX = ev.touches[0].clientX;
                touchStartY = ev.touches[0].clientY;
                touchTracking = true;
            }, { passive: true });
            hero.addEventListener('touchend', function (ev) {
                if (!touchTracking || !ev.changedTouches || !ev.changedTouches.length) {
                    return;
                }
                touchTracking = false;
                var dx = ev.changedTouches[0].clientX - touchStartX;
                var dy = ev.changedTouches[0].clientY - touchStartY;
                var slides = getActiveHeroItems();
                if (slides.length > 1 && Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.5) {
                    stepHeroSlide(dx < 0 ? 1 : -1);
                }
            }, { passive: true });
        }
        var slot = hero.querySelector('.streamflix-hero-content-slot');
        var navEl = hero.querySelector('.streamflix-hero-nav');
        var dotsEl = hero.querySelector('.streamflix-hero-dots');
        if (navEl) {
            navEl.style.display = heroItems.length > 1 ? 'flex' : 'none';
        }

        var slideIdx = state.heroIndex % heroItems.length;
        var item = heroItems[slideIdx];
        var backdropUrl = getItemBackdropUrl(item, 1920);
        var prevItemId = hero.getAttribute('data-hero-item');
        var itemChanged = prevItemId !== item.Id;
        hero.setAttribute('data-hero-item', item.Id);

        if (bgStack.getAttribute('data-src') !== backdropUrl) {
            bgStack.setAttribute('data-src', backdropUrl);
            var layer = document.createElement('div');
            layer.className = 'streamflix-hero-bg';
            var safeHeroBg = safeCssUrl(backdropUrl);
            if (safeHeroBg) {
                layer.style.backgroundImage = 'url("' + safeHeroBg + '")';
            }
            var reveal = function () {
                if (layer.getAttribute('data-shown') === '1' || bgStack.getAttribute('data-src') !== backdropUrl) {
                    return;
                }
                layer.setAttribute('data-shown', '1');
                bgStack.appendChild(layer);
                applyHeroAmbient(backdropUrl);
                void layer.offsetWidth;
                layer.classList.add('is-visible');
                var olds = bgStack.querySelectorAll('.streamflix-hero-bg');
                Array.prototype.forEach.call(olds, function (old) {
                    if (old !== layer) {
                        setTimeout(function () {
                            if (old.parentNode) {
                                old.parentNode.removeChild(old);
                            }
                        }, 1000);
                    }
                });
            };
            var pre = new Image();
            pre.onload = reveal;
            pre.onerror = reveal;
            pre.src = backdropUrl;
            setTimeout(reveal, 1500);
        }

        var activeHeroLibView = (state.activeCategory && state.activeCategory.indexOf('lib:') === 0 && typeof findLibraryViewById === 'function')
            ? findLibraryViewById(state.activeCategory.slice(4))
            : null;
        var activeHeroLibCt = activeHeroLibView ? String(activeHeroLibView.CollectionType || '').toLowerCase() : '';
        var activeHeroLibName = activeHeroLibView ? String(activeHeroLibView.Name || '').trim() : '';
        var isPhotoHero = item.Type === 'Photo'
            || item.Type === 'PhotoAlbum'
            || String(item.MediaType || '').toLowerCase() === 'photo'
            || activeHeroLibCt === 'photos'
            || (activeHeroLibCt === 'homevideos' && /photo/i.test(activeHeroLibName));
        var year = item.ProductionYear ? String(item.ProductionYear) : '';
        var rating = item.OfficialRating ? String(item.OfficialRating) : '';
        var runtime = (item.Type === 'Series' || isPhotoHero) ? '' : formatRuntimeTicks(item.RunTimeTicks);
        var genres = Array.isArray(item.Genres) ? item.Genres.slice(0, 3) : [];
        var community = item.CommunityRating ? Number(item.CommunityRating).toFixed(1) : '';
        var isFav = item.UserData && item.UserData.IsFavorite;
        var hasResume = item.UserData && item.UserData.PlaybackPositionTicks && item.UserData.PlaybackPositionTicks > 0;
        var resumePct = hasResume && item.RunTimeTicks ? Math.min(100, Math.max(2, Math.round(item.UserData.PlaybackPositionTicks / item.RunTimeTicks * 100))) : 0;
        var logoUrl = getItemLogoUrl(item, 800);
        var kicker = isPhotoHero
            ? 'Photos'
            : (item.Type === 'Series'
                ? 'Series'
                : (item.Type === 'BoxSet'
                    ? 'Collection'
                    : (item.Type === 'MusicVideo'
                        ? 'Music Video'
                        : ((item.Type === 'Video' && activeHeroLibCt === 'homevideos') ? (activeHeroLibName || 'Video') : 'Film'))));
        var heroRank = getTop10Rank(item && item.Id);
        var brandInitial = getBrandLogoText().charAt(0) || 'S';
        var slotSig = item.Id + ':' + kicker + ':' + (isFav ? 1 : 0) + ':' + heroRank + ':' + brandInitial + ':' + (item.UserData ? item.UserData.PlaybackPositionTicks || 0 : 0);
        var slotFresh = slot.getAttribute('data-sig') !== slotSig || !slot.firstChild;
        slot.setAttribute('data-sig', slotSig);

        var titleHtml = logoUrl
            ? '<h1 class="streamflix-hero-title streamflix-hero-title-has-logo">'
                + '<img class="streamflix-hero-logo" src="' + escapeHtml(logoUrl) + '" alt="" data-bfx-logo-fallback="hero" />'
                + '<span class="streamflix-hero-title-text">' + escapeHtml(item.Name) + '</span></h1>'
            : '<h1 class="streamflix-hero-title">' + escapeHtml(item.Name) + '</h1>';

        if (slotFresh) {
            slot.innerHTML = ''
                + '<div class="streamflix-hero-content' + (itemChanged ? ' streamflix-hero-swap' : '') + '">'
                + '  <div class="streamflix-hero-brand-row">'
                + '    <span class="streamflix-n-badge">' + escapeHtml(brandInitial) + '</span>'
                + '    <span class="streamflix-hero-series-tag">' + escapeHtml(kicker) + '</span>'
                + (heroRank
                    ? '<span class="streamflix-hero-top10-pill"><b>TOP 10</b><span>#' + heroRank + ' Today</span></span>'
                    : (isRecentlyAdded(item) ? '<span class="streamflix-hero-new">Recently added</span>' : ''))
                + '  </div>'
                + titleHtml
                + '  <div class="streamflix-hero-meta-row">'
                + (community ? '<span class="streamflix-hero-rating">' + icon('star') + escapeHtml(community) + '</span>' : '')
                + (year ? '<span>' + escapeHtml(year) + '</span>' : '')
                + (rating ? '<span class="streamflix-maturity-pill">' + escapeHtml(rating) + '</span>' : '')
                + (runtime ? '<span>' + escapeHtml(runtime.trim()) + '</span>' : '')
                + (genres.length ? '<span class="streamflix-hero-genres">' + genres.map(escapeHtml).join('<i></i>') + '</span>' : '')
                + '  </div>'
                + (item.Overview ? '<p class="streamflix-hero-overview">' + escapeHtml(item.Overview) + '</p>' : '')
                + (resumePct
                    ? '<div class="streamflix-hero-progress"><div class="streamflix-hero-progress-bar"><span style="width:' + resumePct + '%;"></span></div><span>' + escapeHtml(formatTimeLeft(item)) + '</span></div>'
                    : '')
                + '  <div class="streamflix-hero-actions">'
                + '    <button type="button" class="streamflix-hero-play" id="streamflix-hero-play-btn">' + iconLabel('play', hasResume ? sfT('resume') : sfT('play')) + '</button>'
                + '    <button type="button" class="streamflix-hero-secondary" id="streamflix-hero-info-btn">' + iconLabel('info', sfT('more_info')) + '</button>'
                + '    <button type="button" class="streamflix-hero-icon-btn' + (isFav ? ' active' : '') + '" id="streamflix-hero-fav-btn" title="' + (isFav ? 'Remove from My List' : 'Add to My List') + '" aria-label="' + (isFav ? 'Remove from My List' : 'Add to My List') + '">' + icon(isFav ? 'check' : 'plus') + '</button>'
                + '    <button type="button" class="streamflix-hero-icon-btn bfx-hero-mute-btn is-hidden" id="streamflix-hero-mute-btn" title="' + (isHeroPreviewCurrentlyMuted() ? 'Turn on trailer audio' : 'Turn off trailer audio') + '" aria-label="' + (isHeroPreviewCurrentlyMuted() ? 'Turn on trailer audio' : 'Turn off trailer audio') + '">' + icon(isHeroPreviewCurrentlyMuted() ? 'volumeOff' : 'volume') + '</button>'
                + '  </div>'
                + '</div>';
            hydrateCompleteImages(slot);
        }

        if (heroItems.length <= 1) {
            dotsEl.innerHTML = '';
        } else if (dotsEl.children.length === heroItems.length) {
            Array.prototype.forEach.call(dotsEl.children, function (dNode, idx) {
                var wasActive = dNode.classList.contains('active');
                var isNowActive = idx === slideIdx;
                dNode.classList.toggle('active', isNowActive);
                dNode.classList.toggle('done', idx < slideIdx);
                var fillEl = dNode.querySelector('.streamflix-hero-dot-fill');
                if (fillEl) {
                    if (!isNowActive) {
                        fillEl.style.transition = 'none';
                        fillEl.style.transform = idx < slideIdx ? 'scaleX(1)' : 'scaleX(0)';
                        void fillEl.offsetWidth;
                        fillEl.style.transition = '';
                    } else if (!wasActive) {
                        fillEl.style.transition = 'none';
                        fillEl.style.transform = 'scaleX(0)';
                        void fillEl.offsetWidth;
                        fillEl.style.transition = '';
                    }
                }
            });
        } else {
            dotsEl.innerHTML = heroItems.map(function (_, idx) {
                return '<button type="button" class="streamflix-hero-dot' + (idx === slideIdx ? ' active' : '') + (idx < slideIdx ? ' done' : '') + '" data-slide-idx="' + idx + '" aria-label="Show title ' + (idx + 1) + ' of ' + heroItems.length + '"><span class="streamflix-hero-dot-fill"></span></button>';
            }).join('');
            Array.prototype.forEach.call(dotsEl.querySelectorAll('.streamflix-hero-dot'), function (dot) {
                dot.addEventListener('click', function () {
                    state.heroIndex = parseInt(dot.getAttribute('data-slide-idx'), 10) || 0;
                    resetHeroSlideTimelineState();
                    renderHeroSlide();
                    restartHeroTimer(true);
                });
            });
        }

        if (slotFresh) {
            document.getElementById('streamflix-hero-play-btn').addEventListener('click', function () {
                navigateOrPlayItem(item);
            });
            document.getElementById('streamflix-hero-info-btn').addEventListener('click', function () {
                openHeroDetailModal(item);
            });
            document.getElementById('streamflix-hero-fav-btn').addEventListener('click', function () {
                toggleFavoriteItem(item, null);
                renderHeroSlide();
            });
            var muteHeroBtn = document.getElementById('streamflix-hero-mute-btn');
            if (muteHeroBtn) {
                muteHeroBtn.addEventListener('click', function (ev) {
                    ev.stopPropagation();
                    if (!isHeroTrailerAudioAllowed()) {
                        setHeroPreviewMutedPref(true, false);
                        muteHeroBtn.classList.add('is-hidden');
                        return;
                    }
                    var nextMuted = !isHeroPreviewCurrentlyMuted();
                    setHeroPreviewMutedPref(nextMuted, true);
                });
            }
        }

        if (itemChanged) {
            state.heroTrailerAttemptedSlide = '';
            scheduleHeroVideoPreview(item);
        } else if (!state.heroVideoActive && !heroPreviewTimer && state.heroTrailerAttemptedSlide !== item.Id && canAutoplayHeroVideoPreview()) {
            scheduleHeroVideoPreview(item);
        }

        if (prevFocusKey) {
            var focusTarget = null;
            if (prevFocusKey === 'play') {
                focusTarget = document.getElementById('streamflix-hero-play-btn');
            } else if (prevFocusKey === 'info') {
                focusTarget = document.getElementById('streamflix-hero-info-btn');
            } else if (prevFocusKey === 'fav') {
                focusTarget = document.getElementById('streamflix-hero-fav-btn');
            } else if (prevFocusKey === 'prev') {
                focusTarget = hero.querySelector('.streamflix-hero-arrow.prev');
            } else if (prevFocusKey === 'next') {
                focusTarget = hero.querySelector('.streamflix-hero-arrow.next');
            } else if (prevFocusKey === 'dot') {
                focusTarget = dotsEl.querySelector('.streamflix-hero-dot.active') || dotsEl.querySelector('.streamflix-hero-dot');
            }
            if (focusTarget && document.activeElement !== focusTarget) {
                try { focusTarget.focus({ preventScroll: true }); } catch (eFoc) { try { focusTarget.focus(); } catch (e2) {} }
            }
        }
        paintHeroProgress();
    }

    var HERO_TICK_MS = 80;
    var HERO_LEAD_IN_MS = 1400;
    var HERO_FADEOUT_MS = 650;
    var HERO_SETTLE_MS = 950;

    function getHeroTrailerPreviewDurationMs() {
        var sec = (state.config && state.config.heroTrailerPreviewSeconds !== undefined && state.config.heroTrailerPreviewSeconds !== null)
            ? Number(state.config.heroTrailerPreviewSeconds)
            : 6;
        if (!isFinite(sec) || sec <= 0) {
            sec = 6;
        }
        return Math.max(3, Math.min(30, Math.round(sec))) * 1000;
    }

    function isHeroTrailerAudioAllowed() {
        return !(state.config && state.config.allowHeroTrailerAudio === false);
    }

    function loadProfileHeroAudioMutedPref() {
        if (!isHeroTrailerAudioAllowed()) {
            return true;
        }
        var pid = (state.activeProfile && state.activeProfile.id) ? String(state.activeProfile.id) : 'default';
        var saved = loadJson(HERO_AUDIO_PREF_PREFIX + pid, null);
        if (saved && typeof saved === 'object' && typeof saved.muted === 'boolean') {
            return saved.muted;
        }
        return state.heroPreviewMuted !== false;
    }

    function isHeroPreviewCurrentlyMuted() {
        if (!isHeroTrailerAudioAllowed()) {
            return true;
        }
        var pid = (state.activeProfile && state.activeProfile.id) ? String(state.activeProfile.id) : '';
        if (state.heroPreviewMutedLoadedFor !== pid) {
            state.heroPreviewMutedLoadedFor = pid;
            state.heroPreviewMuted = loadProfileHeroAudioMutedPref();
        }
        return Boolean(state.heroPreviewMuted !== false);
    }

    function syncHeroMuteButtonDom() {
        var muteBtn = document.getElementById('streamflix-hero-mute-btn');
        if (!muteBtn) {
            return;
        }
        if (!isHeroTrailerAudioAllowed() || !state.heroVideoActive || heroFadeOutTimer) {
            muteBtn.classList.add('is-hidden');
            return;
        }
        var muted = isHeroPreviewCurrentlyMuted();
        muteBtn.classList.remove('is-hidden');
        muteBtn.innerHTML = icon(muted ? 'volumeOff' : 'volume');
        muteBtn.title = muted ? 'Turn on trailer audio' : 'Turn off trailer audio';
        muteBtn.setAttribute('aria-label', muteBtn.title);
    }

    function setHeroPreviewMutedPref(muted, persist) {
        var wantMuted = !isHeroTrailerAudioAllowed() || Boolean(muted);
        state.heroPreviewMuted = wantMuted;
        var pid = (state.activeProfile && state.activeProfile.id) ? String(state.activeProfile.id) : 'default';
        state.heroPreviewMutedLoadedFor = (state.activeProfile && state.activeProfile.id) ? String(state.activeProfile.id) : '';
        if (persist) {
            saveJson(HERO_AUDIO_PREF_PREFIX + pid, { muted: wantMuted });
        }
        var hero = document.getElementById('streamflix-hero-billboard');
        if (hero && state.heroVideoActive && !heroFadeOutTimer) {
            if (wantMuted) {
                fadeHeroTrailerVolume(heroCurrentVolume, 0, 220, function () {
                    if (activeHeroYtIframe) {
                        sendCommandToYouTubeRelay(activeHeroYtIframe, 'mute', []);
                    }
                    var vMute = hero.querySelector('video.bfx-hero-preview-video');
                    if (vMute) {
                        vMute.muted = true;
                    }
                });
            } else {
                if (activeHeroYtIframe) {
                    sendCommandToYouTubeRelay(activeHeroYtIframe, 'setVolume', [0]);
                    sendCommandToYouTubeRelay(activeHeroYtIframe, 'unMute', []);
                }
                var vUnmute = hero.querySelector('video.bfx-hero-preview-video');
                if (vUnmute) {
                    vUnmute.volume = 0;
                    vUnmute.muted = false;
                }
                fadeHeroTrailerVolume(0, 100, 320);
            }
        }
        syncHeroMuteButtonDom();
    }

    function willCurrentSlideAttemptTrailer() {
        if (!canAutoplayHeroVideoPreview()) {
            return false;
        }
        var items = getActiveHeroItems();
        if (!items || !items.length) {
            return false;
        }
        var it = items[state.heroIndex % items.length];
        if (!it || !it.Id || it.Type === 'TvChannel' || it.Type === 'Program' || it.Type === 'BoxSet') {
            return false;
        }
        var normKey = normalizeGuid((it.Type === 'Episode' && it.SeriesId && (!it.RemoteTrailers || !it.RemoteTrailers.length)) ? it.SeriesId : it.Id);
        if (state.heroTrailerCache && state.heroTrailerCache.hasOwnProperty(normKey) && !state.heroTrailerCache[normKey]) {
            return false;
        }
        return true;
    }

    function resetHeroSlideTimelineState() {
        var intervalMs = getHeroIntervalMs();
        var attemptTrailer = intervalMs > 0 && willCurrentSlideAttemptTrailer();
        var previewMs = getHeroTrailerPreviewDurationMs();
        state.heroElapsed = 0;
        state.heroProgressFrac = 0;
        state.heroPhase = attemptTrailer ? 'preroll' : 'static';
        state.heroPlannedTotalMs = attemptTrailer
            ? Math.max(intervalMs, HERO_LEAD_IN_MS + previewMs + HERO_FADEOUT_MS + HERO_SETTLE_MS)
            : intervalMs;
        state.heroPhaseAnchorFrac = 0;
        state.heroPhaseElapsedMs = 0;
        state.heroPhaseBudgetMs = Math.max(1000, intervalMs);
        state.heroVideoPlayElapsedMs = 0;
        state.heroVideoPlayCapMs = previewMs;
        state.heroFadeOutStarted = false;
        state.heroTrailerOnlyActive = false;
        state.heroWasHardPaused = false;
        state.heroLastTickTs = Date.now();
    }

    function onHeroTrailerUnavailableForSlide() {
        if (state.heroPhase !== 'preroll') {
            return;
        }
        var baseMs = getHeroIntervalMs();
        state.heroPhase = 'tail';
        state.heroPhaseAnchorFrac = state.heroProgressFrac || 0;
        state.heroPhaseElapsedMs = 0;
        state.heroPhaseBudgetMs = Math.max(1800, baseMs - (state.heroElapsed || 0));
    }

    function onHeroTrailerStartedForSlide(targetId) {
        var baseMs = getHeroIntervalMs();
        var previewMs = getHeroTrailerPreviewDurationMs();
        state.heroVideoActive = true;
        state.heroVideoItemId = targetId;
        state.heroPhase = 'video';
        state.heroPhaseElapsedMs = 0;
        state.heroVideoPlayElapsedMs = 0;
        state.heroVideoPlayCapMs = previewMs;
        state.heroFadeOutStarted = false;
        if (baseMs <= 0) {
            state.heroTrailerOnlyActive = true;
            state.heroProgressFrac = 0;
            state.heroPhaseAnchorFrac = 0;
            state.heroPhaseBudgetMs = previewMs + HERO_FADEOUT_MS;
            state.heroLastTickTs = Date.now();
            var hStatic = document.getElementById('streamflix-hero-billboard');
            if (hStatic) {
                hStatic.classList.remove('is-static-rotation');
            }
            paintHeroProgress();
            if (!state.heroTimer) {
                restartHeroTimer(true);
            }
            return;
        }
        state.heroPhaseAnchorFrac = state.heroProgressFrac || 0;
        state.heroPhaseBudgetMs = Math.max(
            previewMs + HERO_FADEOUT_MS + HERO_SETTLE_MS,
            baseMs - (state.heroElapsed || 0)
        );
    }

    function onHeroTrailerEndedEarlyForSlide() {
        stopHeroVideoPreview(true);
        if (state.heroPhase === 'video') {
            state.heroPhase = 'tail';
            state.heroPhaseAnchorFrac = state.heroProgressFrac || 0;
            state.heroPhaseElapsedMs = 0;
            state.heroPhaseBudgetMs = Math.max(1100, Math.min(2200, (state.heroPhaseBudgetMs || 2000) - (state.heroPhaseElapsedMs || 0)));
        }
    }

    function paintHeroProgress() {
        var heroRoot = document.getElementById('streamflix-hero-billboard');
        var fill = heroRoot ? heroRoot.querySelector('.streamflix-hero-dot.active .streamflix-hero-dot-fill') : null;
        if (fill) {
            var intervalMs = getHeroIntervalMs();
            if (intervalMs <= 0 && !state.heroTrailerOnlyActive) {
                if (heroRoot) {
                    heroRoot.classList.add('is-static-rotation');
                }
                fill.style.transform = 'scaleX(1)';
                return;
            }
            if (heroRoot) {
                heroRoot.classList.remove('is-static-rotation');
            }
            var frac = typeof state.heroProgressFrac === 'number'
                ? state.heroProgressFrac
                : ((state.heroElapsed || 0) / Math.max(1000, intervalMs));
            fill.style.transform = 'scaleX(' + Math.min(1, Math.max(0, frac)).toFixed(4) + ')';
        }
    }

    // Unified story-style hero timer: factors trailer preview + crossfade seamlessly into one monotonic [0 -> 1] progress bar
    // with zero reset on trailer start/end, pausing only on hidden tabs, open modals/player, or search.
    function restartHeroTimer(skipReset) {
        if (state.heroTimer) {
            clearInterval(state.heroTimer);
            state.heroTimer = null;
        }
        if (!skipReset) {
            resetHeroSlideTimelineState();
        } else {
            state.heroLastTickTs = Date.now();
        }
        var heroRoot = document.getElementById('streamflix-hero-billboard');
        var intervalMs = getHeroIntervalMs();
        var runTrailerOnly = intervalMs <= 0 && Boolean(state.heroTrailerOnlyActive);
        if (heroRoot) {
            heroRoot.classList.toggle('is-static-rotation', intervalMs <= 0 && !runTrailerOnly);
            heroRoot.classList.remove('is-paused');
        }
        paintHeroProgress();
        if (intervalMs <= 0 && !runTrailerOnly) {
            return;
        }
        state.heroTimer = setInterval(function () {
            var now = Date.now();
            var dt = Math.min(240, Math.max(0, now - (state.heroLastTickTs || now)));
            state.heroLastTickTs = now;

            var heroEl = document.getElementById('streamflix-hero-billboard');
            var curHero = getActiveHeroItems();
            var curInterval = getHeroIntervalMs();
            var trailerOnlyTick = curInterval <= 0 && Boolean(state.heroTrailerOnlyActive);
            if (!heroEl || (curInterval <= 0 && !trailerOnlyTick)) {
                clearInterval(state.heroTimer);
                state.heroTimer = null;
                state.heroTrailerOnlyActive = false;
                if (heroEl && curInterval <= 0) {
                    heroEl.classList.add('is-static-rotation');
                    paintHeroProgress();
                }
                return;
            }
            heroEl.classList.remove('is-static-rotation');
            if (!isHeroTrailerAudioAllowed() && state.heroVideoActive) {
                syncHeroMuteButtonDom();
            }

            var hardPaused = heroHardPaused();
            if (hardPaused) {
                state.heroWasHardPaused = true;
                if (state.heroVideoActive || heroPreviewTimer) {
                    stopHeroVideoPreview(false);
                }
                heroEl.classList.add('is-paused');
                return;
            }
            if (state.heroWasHardPaused) {
                state.heroWasHardPaused = false;
                if (!state.heroVideoActive && (state.heroPhase === 'video' || state.heroPhase === 'preroll')) {
                    var willRetryTrailer = curInterval > 0 && willCurrentSlideAttemptTrailer();
                    state.heroPhase = willRetryTrailer ? 'preroll' : 'tail';
                    state.heroPhaseAnchorFrac = state.heroProgressFrac || 0;
                    state.heroPhaseElapsedMs = 0;
                    state.heroPhaseBudgetMs = Math.max(2200, (curInterval || 9000) * (1 - (state.heroProgressFrac || 0)));
                }
            }
            if (!state.heroVideoActive && !heroPreviewTimer && curHero.length > 0 && !trailerOnlyTick) {
                var activeSlideItem = curHero[state.heroIndex % curHero.length];
                if (activeSlideItem && activeSlideItem.Id && state.heroTrailerAttemptedSlide !== activeSlideItem.Id && canAutoplayHeroVideoPreview()) {
                    scheduleHeroVideoPreview(activeSlideItem);
                }
            }
            // Hero trailers never pause mid-play and expose zero pause/unpause UI; single-item slides still run trailer preview cap cleanly
            heroEl.classList.toggle('is-paused', curHero.length <= 1 && !trailerOnlyTick);
            if (curHero.length <= 1 && !trailerOnlyTick) {
                if (state.heroVideoActive && !state.heroFadeOutStarted) {
                    state.heroVideoPlayElapsedMs = (state.heroVideoPlayElapsedMs || 0) + dt;
                    if (state.heroVideoPlayElapsedMs >= (state.heroVideoPlayCapMs || getHeroTrailerPreviewDurationMs())) {
                        state.heroFadeOutStarted = true;
                        beginHeroTrailerCrossfadeOut(state.heroVideoItemId);
                    }
                }
                return;
            }

            if (trailerOnlyTick) {
                state.heroPhaseElapsedMs = (state.heroPhaseElapsedMs || 0) + dt;
                var staticBudget = Math.max(1000, state.heroPhaseBudgetMs || (getHeroTrailerPreviewDurationMs() + HERO_FADEOUT_MS));
                state.heroProgressFrac = Math.min(1, state.heroPhaseElapsedMs / staticBudget);
                paintHeroProgress();
                if (state.heroProgressFrac >= 0.9995 || (!state.heroVideoActive && !heroFadeOutTimer)) {
                    state.heroTrailerOnlyActive = false;
                    clearInterval(state.heroTimer);
                    state.heroTimer = null;
                    heroEl.classList.add('is-static-rotation');
                    paintHeroProgress();
                }
                return;
            }

            state.heroElapsed = (state.heroElapsed || 0) + dt;
            var candidateFrac = state.heroProgressFrac || 0;

            if (state.heroPhase === 'video') {
                state.heroPhaseElapsedMs = (state.heroPhaseElapsedMs || 0) + dt;
                if (state.heroVideoActive && !state.heroFadeOutStarted) {
                    state.heroVideoPlayElapsedMs = (state.heroVideoPlayElapsedMs || 0) + dt;
                    if (state.heroVideoPlayElapsedMs >= (state.heroVideoPlayCapMs || getHeroTrailerPreviewDurationMs())) {
                        state.heroFadeOutStarted = true;
                        beginHeroTrailerCrossfadeOut(state.heroVideoItemId);
                    }
                }
                var vBudget = Math.max(1000, state.heroPhaseBudgetMs || curInterval);
                candidateFrac = (state.heroPhaseAnchorFrac || 0) + (1 - (state.heroPhaseAnchorFrac || 0)) * (state.heroPhaseElapsedMs / vBudget);
            } else if (state.heroPhase === 'tail') {
                state.heroPhaseElapsedMs = (state.heroPhaseElapsedMs || 0) + dt;
                var tBudget = Math.max(800, state.heroPhaseBudgetMs || 1800);
                candidateFrac = (state.heroPhaseAnchorFrac || 0) + (1 - (state.heroPhaseAnchorFrac || 0)) * (state.heroPhaseElapsedMs / tBudget);
            } else if (state.heroPhase === 'preroll') {
                var planned = Math.max(curInterval, state.heroPlannedTotalMs || curInterval);
                var rawPre = state.heroElapsed / planned;
                // Keep smooth forward motion while waiting for buffer, capping at 72% until trailer resolves or times out
                var stillWaiting = Boolean(heroPreviewTimer || activeHeroYtIframe || heroEl.querySelector('video.bfx-hero-preview-video'));
                candidateFrac = stillWaiting ? Math.min(0.72, rawPre) : rawPre;
            } else {
                candidateFrac = state.heroElapsed / curInterval;
            }

            // Strictly monotonic within the current slide: never jump backward or reset
            state.heroProgressFrac = Math.min(1, Math.max(state.heroProgressFrac || 0, candidateFrac));

            if (state.heroProgressFrac >= 0.9995) {
                stopHeroVideoPreview(true);
                state.heroIndex = (state.heroIndex + 1) % curHero.length;
                resetHeroSlideTimelineState();
                renderHeroSlide();
                return;
            }
            paintHeroProgress();
        }, HERO_TICK_MS);
    }

    // Let the hero billboard bleed up underneath Jellyfin's fixed header for an edge-to-edge look,
    // and keep .streamflix-subnav pinned at the exact same vertical Y coordinate on hero and hero-less tabs.
    function syncHeroBleed(hub) {
        hub = hub || document.getElementById('streamflix-cinema-hub');
        if (!hub) {
            return;
        }
        var offset = 0;
        try {
            var el = hub.parentNode;
            while (el && el.nodeType === 1) {
                offset += el.scrollTop || 0;
                el = el.parentNode;
            }
            offset += hub.getBoundingClientRect().top + (window.pageYOffset || 0);
        } catch (e) {
            offset = 0;
        }
        offset = Math.max(0, Math.min(220, Math.round(offset)));

        var headerH = (window.innerWidth || 1024) <= 640 ? 54 : 64;
        if (typeof window.getComputedStyle === 'function') {
            try {
                var cssHeaderH = parseInt(window.getComputedStyle(hub).getPropertyValue('--bfx-header-h'), 10);
                if (isFinite(cssHeaderH) && cssHeaderH > 0) {
                    headerH = cssHeaderH;
                }
            } catch (eHdr) {}
        }
        var subnavTop = Math.max(0, headerH - offset);
        hub.style.setProperty('--bfx-subnav-top', subnavTop + 'px');

        if (!hub.classList.contains('streamflix-has-hero')) {
            hub.style.removeProperty('--bfx-bleed');
            hub.style.removeProperty('--bfx-hero-pad-top');
            return;
        }
        hub.style.setProperty('--bfx-bleed', offset + 'px');
        var topAnchor = Math.max(offset, headerH);
        var subnav = hub.querySelector('.streamflix-subnav');
        var subnavH = (subnav && subnav.offsetHeight) ? subnav.offsetHeight : 62;
        var padTop = Math.round(topAnchor + subnavH + 20);
        hub.style.setProperty('--bfx-hero-pad-top', padTop + 'px');
    }

    function heroHardPaused() {
        var hub = document.getElementById('streamflix-cinema-hub');
        return Boolean(document.hidden || state.searchQuery || state.browseFilter || isGateOpen() || isVideoPlayerActive()
            || !hub || hub.style.display === 'none' || !isOnHomeRoute()
            || document.body.classList.contains('streamflix-modal-open') || document.querySelector('.streamflix-modal-backdrop'));
    }

    /* Ambient colour: sample the backdrop and let the page below the hero take on its hue */
    function rgbToHsl(rgb) {
        var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
        var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        var h = 0, s = 0, l = (mx + mn) / 2;
        if (mx !== mn) {
            var d = mx - mn;
            s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
            h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : (mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
            h /= 6;
        }
        return [h, s, l];
    }

    function hslToRgb(hsl) {
        var h = hsl[0], s = hsl[1], l = hsl[2];
        if (s === 0) {
            return [l * 255, l * 255, l * 255];
        }
        var hue = function (p, q, t) {
            if (t < 0) { t += 1; }
            if (t > 1) { t -= 1; }
            if (t < 1 / 6) { return p + (q - p) * 6 * t; }
            if (t < 1 / 2) { return q; }
            if (t < 2 / 3) { return p + (q - p) * (2 / 3 - t) * 6; }
            return p;
        };
        var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        var p = 2 * l - q;
        return [hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255];
    }

    function sampleAmbientColor(url, cb) {
        if (state.ambientCache[url]) {
            cb(state.ambientCache[url]);
            return;
        }
        var img = new Image();
        img.onload = function () {
            try {
                var c = document.createElement('canvas');
                c.width = 32;
                c.height = 18;
                var ctx = c.getContext && c.getContext('2d');
                if (!ctx) {
                    return;
                }
                ctx.drawImage(img, 0, 0, 32, 18);
                var d = ctx.getImageData(0, 0, 32, 18).data;
                var r = 0, g = 0, b = 0, w = 0, ar = 0, ag = 0, ab = 0, n = 0;
                for (var i = 0; i < d.length; i += 4) {
                    var R = d[i], G = d[i + 1], B = d[i + 2];
                    var hsl = rgbToHsl([R, G, B]);
                    ar += R; ag += G; ab += B; n++;
                    if (hsl[2] > 0.12 && hsl[2] < 0.82 && hsl[1] > 0.22) {
                        var wt = hsl[1] * hsl[1];
                        r += R * wt; g += G * wt; b += B * wt; w += wt;
                    }
                }
                var vivid = w > 0.6;
                var base = vivid ? [r / w, g / w, b / w] : [ar / n, ag / n, ab / n];
                var out = rgbToHsl(base);
                out[1] = Math.min(0.72, Math.max(out[1], vivid ? 0.38 : 0.08));
                out[2] = 0.3;
                var css = 'rgb(' + hslToRgb(out).map(function (v) { return Math.round(v); }).join(', ') + ')';
                putAmbientCache(url, css);
                cb(css);
            } catch (e) {
                // cross-origin artwork taints the canvas — keep the neutral background
            }
        };
        img.src = url;
    }

    var heroPreviewTimer = null;
    var heroYtWatchdogTimer = null;
    var heroPlayCapTimer = null;
    var heroFadeOutTimer = null;
    var heroAudioFadeTimer = null;
    var heroCurrentVolume = 0;
    var activeHeroYtIframe = null;
    var heroYtMessageBound = false;

    function clearHeroAudioFadeTimer() {
        if (heroAudioFadeTimer) {
            clearInterval(heroAudioFadeTimer);
            heroAudioFadeTimer = null;
        }
    }

    function applyImmediateHeroTrailerVolume(volInt) {
        var clamped = Math.max(0, Math.min(100, Math.round(Number(volInt) || 0)));
        heroCurrentVolume = clamped;
        if (activeHeroYtIframe) {
            sendCommandToYouTubeRelay(activeHeroYtIframe, 'setVolume', [clamped]);
        }
        var hero = document.getElementById('streamflix-hero-billboard');
        var vid = hero && hero.querySelector('video.bfx-hero-preview-video');
        if (vid) {
            try { vid.volume = clamped / 100; } catch (eVol) {}
        }
    }

    function fadeHeroTrailerVolume(fromVol, toVol, durationMs, onDone) {
        clearHeroAudioFadeTimer();
        var startVol = Math.max(0, Math.min(100, Number(fromVol) || 0));
        var endVol = Math.max(0, Math.min(100, Number(toVol) || 0));
        if (!durationMs || durationMs <= 40 || prefersReducedMotion()) {
            applyImmediateHeroTrailerVolume(endVol);
            if (typeof onDone === 'function') { onDone(); }
            return;
        }
        var startedAt = Date.now();
        applyImmediateHeroTrailerVolume(startVol);
        heroAudioFadeTimer = setInterval(function () {
            var t = Math.min(1, (Date.now() - startedAt) / durationMs);
            // Smooth cosine ease-in-out curve for natural cinema audio ducking
            var eased = 0.5 - 0.5 * Math.cos(Math.PI * t);
            var cur = startVol + (endVol - startVol) * eased;
            applyImmediateHeroTrailerVolume(cur);
            if (t >= 1) {
                clearHeroAudioFadeTimer();
                if (typeof onDone === 'function') { onDone(); }
            }
        }, 45);
    }

    function extractYouTubeVideoIdClient(rawUrl) {
        if (!rawUrl || typeof rawUrl !== 'string') {
            return '';
        }
        var trimmed = rawUrl.trim();
        if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) {
            return trimmed;
        }
        try {
            var u = new URL(trimmed);
            var host = String(u.hostname || '').toLowerCase().replace(/^(www\.|m\.)/, '');
            var cand = '';
            if (host === 'youtu.be') {
                cand = String(u.pathname || '').replace(/^\/+/, '').split('/')[0] || '';
            } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
                var p = String(u.pathname || '').replace(/^\/+/, '');
                if (p.toLowerCase() === 'watch') {
                    cand = u.searchParams.get('v') || '';
                } else {
                    var segs = p.split('/');
                    if (segs.length >= 2 && /^(embed|v|shorts|live)$/i.test(segs[0])) {
                        cand = segs[1] || '';
                    }
                }
            }
            return /^[A-Za-z0-9_-]{11}$/.test(cand) ? cand : '';
        } catch (eUrl) {
            return '';
        }
    }

    function extractClientRemoteYouTubeId(item) {
        if (!item || !Array.isArray(item.RemoteTrailers)) {
            return '';
        }
        for (var i = 0; i < item.RemoteTrailers.length; i++) {
            var rt = item.RemoteTrailers[i];
            var vid = extractYouTubeVideoIdClient(rt && (rt.Url || rt.url));
            if (vid) {
                return vid;
            }
        }
        return '';
    }

    function buildYouTubeRelaySrc(youtubeId, opts) {
        opts = opts || {};
        var startSec = Number(opts.startSeconds) > 0 ? Math.floor(Number(opts.startSeconds)) : 0;
        var isHero = Boolean(opts.hero);
        var forceMute = (isHero && !isHeroTrailerAudioAllowed()) || opts.mute !== false;
        return apiBase() + '/StreamFlix/Trailers/Embed/' + encodeURIComponent(youtubeId)
            + '?autoplay=' + (opts.autoplay === false ? '0' : '1')
            + '&mute=' + (forceMute ? '1' : '0')
            + '&controls=' + (opts.controls ? '1' : '0')
            + (isHero ? '&hero=1' : '')
            + (opts.loop ? '&loop=1' : '')
            + (startSec > 0 ? ('&start=' + startSec) : '');
    }

    function sendCommandToYouTubeRelay(iframeEl, cmd, args) {
        if (!iframeEl || !iframeEl.contentWindow) {
            return;
        }
        try {
            iframeEl.contentWindow.postMessage({
                target: 'streamflix-yt',
                cmd: cmd,
                args: Array.isArray(args) ? args : []
            }, '*');
        } catch (ePost) {}
    }

    function resolveItemTrailerDescriptor(item) {
        if (!item || !item.Id) {
            return Promise.resolve(null);
        }
        var lookupId = (item.Type === 'Episode' && item.SeriesId && (!item.RemoteTrailers || !item.RemoteTrailers.length))
            ? item.SeriesId
            : item.Id;
        var normKey = normalizeGuid(lookupId);
        if (!state.heroTrailerCache) {
            state.heroTrailerCache = {};
        }
        if (!state.heroTrailerInFlight) {
            state.heroTrailerInFlight = {};
        }
        if (state.heroTrailerCache.hasOwnProperty(normKey)) {
            return Promise.resolve(state.heroTrailerCache[normKey]);
        }
        if (state.heroTrailerInFlight[normKey]) {
            return state.heroTrailerInFlight[normKey];
        }

        var clientRemoteYt = extractClientRemoteYouTubeId(item);
        var activeProfId = (state.activeProfile && state.activeProfile.id) ? String(state.activeProfile.id) : '';
        var resolveUrl = '/StreamFlix/Trailers/Resolve?itemId=' + encodeURIComponent(lookupId)
            + (activeProfId ? ('&profileId=' + encodeURIComponent(activeProfId)) : '');
        var p = apiFetch(resolveUrl)
            .then(function (res) {
                var desc = null;
                if (res && res.ok && res.kind === 'youtube' && res.youtubeId && /^[A-Za-z0-9_-]{11}$/.test(res.youtubeId)) {
                    desc = { kind: 'youtube', youtubeId: res.youtubeId, title: res.title || '' };
                } else if (clientRemoteYt) {
                    desc = { kind: 'youtube', youtubeId: clientRemoteYt, title: item.Name || '' };
                } else if (res && res.ok && res.kind === 'local' && res.localTrailerId) {
                    desc = { kind: 'local', localTrailerId: res.localTrailerId, title: res.title || '' };
                }
                state.heroTrailerCache[normKey] = desc;
                delete state.heroTrailerInFlight[normKey];
                return desc;
            })
            .catch(function () {
                var fallback = clientRemoteYt ? { kind: 'youtube', youtubeId: clientRemoteYt, title: item.Name || '' } : null;
                state.heroTrailerCache[normKey] = fallback;
                delete state.heroTrailerInFlight[normKey];
                return fallback;
            });

        state.heroTrailerInFlight[normKey] = p;
        return p;
    }

    function beginHeroTrailerCrossfadeOut(targetId) {
        if (heroFadeOutTimer) {
            return;
        }
        var curHero = document.getElementById('streamflix-hero-billboard');
        if (!curHero || (targetId && curHero.getAttribute('data-hero-item') !== targetId)) {
            stopHeroVideoPreview(true);
            return;
        }
        var muteBtn = document.getElementById('streamflix-hero-mute-btn');
        if (muteBtn) {
            muteBtn.classList.add('is-hidden');
        }
        var wasUnmuted = isHeroTrailerAudioAllowed() && !isHeroPreviewCurrentlyMuted() && heroCurrentVolume > 0;
        if (wasUnmuted) {
            fadeHeroTrailerVolume(heroCurrentVolume, 0, Math.max(200, HERO_FADEOUT_MS - 60), function () {
                if (activeHeroYtIframe) {
                    sendCommandToYouTubeRelay(activeHeroYtIframe, 'mute', []);
                }
                var vDone = curHero.querySelector('video.bfx-hero-preview-video');
                if (vDone) {
                    vDone.muted = true;
                }
            });
        } else {
            if (activeHeroYtIframe) {
                sendCommandToYouTubeRelay(activeHeroYtIframe, 'mute', []);
            }
            var vImmediate = curHero.querySelector('video.bfx-hero-preview-video');
            if (vImmediate) {
                vImmediate.muted = true;
            }
        }
        if (activeHeroYtIframe) {
            var ytWrap = activeHeroYtIframe.parentNode;
            if (ytWrap && ytWrap.classList) {
                ytWrap.classList.remove('is-playing');
            }
        }
        var vid = curHero.querySelector('video.bfx-hero-preview-video');
        if (vid) {
            vid.classList.remove('is-playing');
        }
        heroFadeOutTimer = setTimeout(function () {
            heroFadeOutTimer = null;
            // Tear down trailer DOM cleanly WITHOUT calling restartHeroTimer() so the Hero progress bar never resets!
            stopHeroVideoPreview(true);
        }, HERO_FADEOUT_MS);
    }

    function scheduleHeroPreviewPlayCap(targetId) {
        // When auto-rotation is disabled (HeroRotationSeconds === 0), enforce preview cap via standalone timer;
        // when auto-rotation is active, restartHeroTimer's unified tick loop drives beginHeroTrailerCrossfadeOut in sync with hover-pause.
        if (getHeroIntervalMs() > 0 || heroPlayCapTimer || heroFadeOutTimer) {
            return;
        }
        heroPlayCapTimer = setTimeout(function () {
            heroPlayCapTimer = null;
            beginHeroTrailerCrossfadeOut(targetId);
        }, getHeroTrailerPreviewDurationMs());
    }

    function ensureHeroYouTubeMessageListener() {
        if (heroYtMessageBound) {
            return;
        }
        heroYtMessageBound = true;
        window.addEventListener('message', function (ev) {
            var d = ev && ev.data;
            if (!d || d.source !== 'streamflix-yt' || !activeHeroYtIframe || ev.source !== activeHeroYtIframe.contentWindow) {
                return;
            }
            var curHero = document.getElementById('streamflix-hero-billboard');
            var targetId = activeHeroYtIframe.getAttribute('data-target-item') || '';
            if (!curHero || !targetId || curHero.getAttribute('data-hero-item') !== targetId || heroHardPaused()) {
                stopHeroVideoPreview(false);
                return;
            }
            if (d.event === 'state') {
                if (d.state === 1) {
                    if (heroYtWatchdogTimer) {
                        clearTimeout(heroYtWatchdogTimer);
                        heroYtWatchdogTimer = null;
                    }
                    var firstStart = !state.heroVideoActive;
                    if (firstStart) {
                        onHeroTrailerStartedForSlide(targetId);
                    }
                    var wrap = activeHeroYtIframe.parentNode;
                    if (wrap && wrap.classList && !heroFadeOutTimer) {
                        wrap.classList.add('is-playing');
                    }
                    curHero.classList.add('is-video-playing');
                    var shouldMute = isHeroPreviewCurrentlyMuted();
                    if (!shouldMute && !heroFadeOutTimer && firstStart) {
                        sendCommandToYouTubeRelay(activeHeroYtIframe, 'setVolume', [0]);
                        sendCommandToYouTubeRelay(activeHeroYtIframe, 'unMute', []);
                        fadeHeroTrailerVolume(0, 100, 420);
                    } else if (shouldMute) {
                        sendCommandToYouTubeRelay(activeHeroYtIframe, 'mute', []);
                    }
                    syncHeroMuteButtonDom();
                    scheduleHeroPreviewPlayCap(targetId);
                } else if (d.state === 0) {
                    onHeroTrailerEndedEarlyForSlide();
                }
            } else if (d.event === 'error') {
                stopHeroVideoPreview(true);
                onHeroTrailerUnavailableForSlide();
            }
        });
    }

    function stopHeroVideoPreview(endedNaturally) {
        clearHeroAudioFadeTimer();
        heroCurrentVolume = 0;
        if (heroPreviewTimer) {
            clearTimeout(heroPreviewTimer);
            heroPreviewTimer = null;
        }
        if (heroYtWatchdogTimer) {
            clearTimeout(heroYtWatchdogTimer);
            heroYtWatchdogTimer = null;
        }
        if (heroPlayCapTimer) {
            clearTimeout(heroPlayCapTimer);
            heroPlayCapTimer = null;
        }
        if (heroFadeOutTimer) {
            clearTimeout(heroFadeOutTimer);
            heroFadeOutTimer = null;
        }
        if (!endedNaturally) {
            state.heroTrailerAttemptedSlide = '';
        }
        activeHeroYtIframe = null;
        state.heroVideoActive = false;
        state.heroVideoItemId = '';
        var hero = document.getElementById('streamflix-hero-billboard');
        if (!hero) {
            return;
        }
        hero.classList.remove('is-video-playing');
        var muteBtn = document.getElementById('streamflix-hero-mute-btn');
        if (muteBtn) {
            muteBtn.classList.add('is-hidden');
        }
        var ytWraps = hero.querySelectorAll('.bfx-hero-yt-wrap');
        Array.prototype.forEach.call(ytWraps, function (w) {
            var ifr = w.querySelector('iframe');
            if (ifr) {
                try { ifr.src = 'about:blank'; } catch (eIfr) {}
            }
            if (w.parentNode) {
                w.parentNode.removeChild(w);
            }
        });
        var vids = hero.querySelectorAll('video.bfx-hero-preview-video');
        Array.prototype.forEach.call(vids, function (v) {
            try {
                v.pause();
                v.removeAttribute('src');
                v.load();
            } catch (eV) {}
            if (v.parentNode) {
                v.parentNode.removeChild(v);
            }
        });
    }

    function canAutoplayHeroVideoPreview() {
        if (!state.config || state.config.enableHeroTrailerPreview === false) {
            return false;
        }
        if (!state.activeProfile || state.activeProfile.autoplayPreviews === false) {
            return false;
        }
        if (heroHardPaused()) {
            return false;
        }
        if (typeof isMobileDockViewportActive === 'function' && isMobileDockViewportActive()) {
            return false;
        }
        try {
            if (navigator.connection && (navigator.connection.saveData || /2g|3g/i.test(String(navigator.connection.effectiveType || '')))) {
                return false;
            }
        } catch (eConn) {}
        return true;
    }

    function scheduleHeroVideoPreview(item) {
        stopHeroVideoPreview(false);
        if (!item || !item.Id || !canAutoplayHeroVideoPreview()) {
            return;
        }
        if (item.Type === 'TvChannel' || item.Type === 'Program' || item.Type === 'BoxSet') {
            state.heroTrailerAttemptedSlide = item.Id;
            return;
        }
        var targetId = item.Id;
        state.heroTrailerAttemptedSlide = targetId;
        var descriptorPromise = resolveItemTrailerDescriptor(item);

        heroPreviewTimer = setTimeout(function () {
            heroPreviewTimer = null;
            if (!canAutoplayHeroVideoPreview()) {
                state.heroTrailerAttemptedSlide = '';
                return;
            }
            var hero = document.getElementById('streamflix-hero-billboard');
            if (!hero || hero.getAttribute('data-hero-item') !== targetId) {
                return;
            }
            var auth = getJellyfinAuthContext();
            if (!auth || !auth.userId || !auth.token) {
                return;
            }

            descriptorPromise.then(function (desc) {
                if (!desc || !canAutoplayHeroVideoPreview()) {
                    if (!desc) {
                        onHeroTrailerUnavailableForSlide();
                    }
                    return;
                }
                var curHero = document.getElementById('streamflix-hero-billboard');
                var bgStack = curHero && curHero.querySelector('.streamflix-hero-bg-stack');
                if (!curHero || !bgStack || curHero.getAttribute('data-hero-item') !== targetId) {
                    return;
                }

                if (desc.kind === 'youtube' && desc.youtubeId) {
                    ensureHeroYouTubeMessageListener();
                    var wrap = document.createElement('div');
                    wrap.className = 'bfx-hero-yt-wrap';
                    var ifr = document.createElement('iframe');
                    ifr.className = 'bfx-hero-yt-iframe';
                    ifr.setAttribute('data-target-item', targetId);
                    ifr.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
                    ifr.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture');
                    ifr.setAttribute('tabindex', '-1');
                    ifr.setAttribute('aria-hidden', 'true');
                    ifr.setAttribute('title', (desc.title || item.Name || 'Trailer') + ' Preview');
                    ifr.src = buildYouTubeRelaySrc(desc.youtubeId, { autoplay: true, mute: true, controls: false, startSeconds: 10, hero: true });
                    activeHeroYtIframe = ifr;
                    wrap.appendChild(ifr);
                    bgStack.appendChild(wrap);
                    heroYtWatchdogTimer = setTimeout(function () {
                        heroYtWatchdogTimer = null;
                        if (activeHeroYtIframe === ifr && !state.heroVideoActive) {
                            stopHeroVideoPreview(true);
                            onHeroTrailerUnavailableForSlide();
                        }
                    }, 3500);
                    return;
                }

                if (desc.kind === 'local' && desc.localTrailerId) {
                    var streamUrl = apiBase() + '/Videos/' + encodeURIComponent(desc.localTrailerId) + '/stream?static=true&api_key=' + encodeURIComponent(auth.token);
                    var vid = document.createElement('video');
                    vid.className = 'bfx-hero-preview-video';
                    var shouldStartMuted = isHeroPreviewCurrentlyMuted();
                    vid.muted = true;
                    vid.volume = 0;
                    vid.playsInline = true;
                    vid.setAttribute('playsinline', '');
                    vid.setAttribute('webkit-playsinline', '');
                    vid.preload = 'metadata';
                    vid.src = streamUrl;

                    var onEnded = function () {
                        if (state.heroVideoItemId === targetId) {
                            onHeroTrailerEndedEarlyForSlide();
                        }
                    };
                    var onErr = function () {
                        stopHeroVideoPreview(true);
                        onHeroTrailerUnavailableForSlide();
                    };
                    vid.addEventListener('playing', function () {
                        if (curHero.getAttribute('data-hero-item') !== targetId || heroHardPaused()) {
                            stopHeroVideoPreview(false);
                            return;
                        }
                        var firstStart = !state.heroVideoActive;
                        if (firstStart) {
                            onHeroTrailerStartedForSlide(targetId);
                        }
                        vid.classList.add('is-playing');
                        curHero.classList.add('is-video-playing');
                        if (!shouldStartMuted && isHeroTrailerAudioAllowed() && !heroFadeOutTimer && firstStart) {
                            vid.volume = 0;
                            vid.muted = false;
                            fadeHeroTrailerVolume(0, 100, 420);
                        } else {
                            vid.muted = true;
                        }
                        syncHeroMuteButtonDom();
                        scheduleHeroPreviewPlayCap(targetId);
                    });
                    vid.addEventListener('ended', onEnded);
                    vid.addEventListener('error', onErr);

                    bgStack.appendChild(vid);
                    var playPromise = vid.play();
                    if (playPromise && typeof playPromise.catch === 'function') {
                        playPromise.catch(function () {
                            stopHeroVideoPreview(true);
                            onHeroTrailerUnavailableForSlide();
                        });
                    }
                }
            });
        }, HERO_LEAD_IN_MS);
    }

    function applyHeroAmbient(url) {
        sampleAmbientColor(url, function (css) {
            var hub = document.getElementById('streamflix-cinema-hub');
            var stack = document.querySelector('#streamflix-hero-billboard .streamflix-hero-bg-stack');
            if (hub && stack && stack.getAttribute('data-src') === url) {
                hub.style.setProperty('--bfx-ambient', css);
            }
        });
    }
