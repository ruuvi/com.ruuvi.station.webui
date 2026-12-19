// The app uses just these glyphs. Keep their original view boxes and paths.
// Sources and licenses are in public/licenses/icons.txt.
function Icon({ size = "1em", ...props }) {
    return (
        <svg
            stroke="currentColor"
            fill="currentColor"
            strokeWidth="0"
            viewBox="0 0 24 24"
            {...props}
            style={{ color: props.color, ...props.style }}
            height={size}
            width={size}
            xmlns="http://www.w3.org/2000/svg"
        />
    );
}

function MaterialIcon({ d, ...props }) {
    return (
        <Icon {...props}>
            <path fill="none" d="M0 0h24v24H0z" />
            <path d={d} />
        </Icon>
    );
}

export const MdAdd = (props) => <MaterialIcon {...props} d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z" />;
export const MdArrowBack = (props) => <MaterialIcon {...props} d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20z" />;
export const MdArrowDropDown = (props) => <MaterialIcon {...props} d="m7 10 5 5 5-5z" />;
export const MdArrowForward = (props) => <MaterialIcon {...props} d="m12 4-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z" />;
export const MdCheck = (props) => <MaterialIcon {...props} d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />;
export const MdChevronRight = (props) => <MaterialIcon {...props} d="M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z" />;
export const MdClose = (props) => <MaterialIcon {...props} d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />;
export const MdClear = MdClose;
export const MdContentCopy = (props) => <MaterialIcon {...props} d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2m0 16H8V7h11z" />;
export const MdFileDownload = (props) => <MaterialIcon {...props} d="M19 9h-4V3H9v6H5l7 7zM5 18v2h14v-2z" />;
export const MdFullscreen = (props) => <MaterialIcon {...props} d="M7 14H5v5h5v-2H7zm-2-4h2V7h3V5H5zm12 7h-3v2h5v-5h-2zM14 5v2h3v3h2V5z" />;
export const MdFullscreenExit = (props) => <MaterialIcon {...props} d="M5 16h3v3h2v-5H5zm3-8H5v2h5V5H8zm6 11h2v-3h3v-2h-5zm2-11V5h-2v5h5V8z" />;
export const MdInfo = (props) => <MaterialIcon {...props} d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2m1 15h-2v-6h2zm0-8h-2V7h2z" />;
export const MdMenu = (props) => <MaterialIcon {...props} d="M3 18h18v-2H3zm0-5h18v-2H3zm0-7v2h18V6z" />;
export const MdMoreVert = (props) => <MaterialIcon {...props} d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2m0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2m0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2" />;
export const MdOpenInNew = (props) => <MaterialIcon {...props} d="M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2v-7h-2zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3z" />;
export const MdOutlineNightlight = (props) => <MaterialIcon {...props} d="M14 4c.34 0 .68.02 1.01.07C13.1 6.23 12 9.05 12 12s1.1 5.77 3.01 7.93c-.33.05-.67.07-1.01.07-4.41 0-8-3.59-8-8s3.59-8 8-8m0-2C8.48 2 4 6.48 4 12s4.48 10 10 10c1.82 0 3.53-.5 5-1.35-2.99-1.73-5-4.95-5-8.65s2.01-6.92 5-8.65A10 10 0 0 0 14 2" />;
export const MdUnfoldMore = (props) => <MaterialIcon {...props} d="M12 5.83 15.17 9l1.41-1.41L12 3 7.41 7.59 8.83 9zm0 12.34L8.83 15l-1.41 1.41L12 21l4.59-4.59L15.17 15z" />;

function FeatherIcon(props) {
    return <Icon fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props} />;
}

export const FiCheck = (props) => (
    <FeatherIcon {...props}>
        <polyline points="20 6 9 17 4 12" />
    </FeatherIcon>
);

export const FiLink = (props) => (
    <FeatherIcon {...props}>
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </FeatherIcon>
);

export const FiX = (props) => (
    <FeatherIcon {...props}>
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
    </FeatherIcon>
);

export const IoClose = (props) => (
    <Icon viewBox="0 0 512 512" {...props}>
        <path d="m289.94 256 95-95A24 24 0 0 0 351 127l-95 95-95-95a24 24 0 0 0-34 34l95 95-95 95a24 24 0 1 0 34 34l95-95 95 95a24 24 0 0 0 34-34z" />
    </Icon>
);

export const AiOutlineCalendar = (props) => (
    <Icon viewBox="0 0 1024 1024" {...props}>
        <path d="M880 184H712v-64c0-4.4-3.6-8-8-8h-56c-4.4 0-8 3.6-8 8v64H384v-64c0-4.4-3.6-8-8-8h-56c-4.4 0-8 3.6-8 8v64H144c-17.7 0-32 14.3-32 32v664c0 17.7 14.3 32 32 32h736c17.7 0 32-14.3 32-32V216c0-17.7-14.3-32-32-32zm-40 656H184V460h656v380zM184 392V256h128v48c0 4.4 3.6 8 8 8h56c4.4 0 8-3.6 8-8v-48h256v48c0 4.4 3.6 8 8 8h56c4.4 0 8-3.6 8-8v-48h128v136H184z" />
    </Icon>
);

export const FaCog = (props) => (
    <Icon viewBox="0 0 512 512" {...props}>
        <path d="M487.4 315.7l-42.6-24.6c4.3-23.2 4.3-47 0-70.2l42.6-24.6c4.9-2.8 7.1-8.6 5.5-14-11.1-35.6-30-67.8-54.7-94.6-3.8-4.1-10-5.1-14.8-2.3L380.8 110c-17.9-15.4-38.5-27.3-60.8-35.1V25.8c0-5.6-3.9-10.5-9.4-11.7-36.7-8.2-74.3-7.8-109.2 0-5.5 1.2-9.4 6.1-9.4 11.7V75c-22.2 7.9-42.8 19.8-60.8 35.1L88.7 85.5c-4.9-2.8-11-1.9-14.8 2.3-24.7 26.7-43.6 58.9-54.7 94.6-1.7 5.4.6 11.2 5.5 14L67.3 221c-4.3 23.2-4.3 47 0 70.2l-42.6 24.6c-4.9 2.8-7.1 8.6-5.5 14 11.1 35.6 30 67.8 54.7 94.6 3.8 4.1 10 5.1 14.8 2.3l42.6-24.6c17.9 15.4 38.5 27.3 60.8 35.1v49.2c0 5.6 3.9 10.5 9.4 11.7 36.7 8.2 74.3 7.8 109.2 0 5.5-1.2 9.4-6.1 9.4-11.7v-49.2c22.2-7.9 42.8-19.8 60.8-35.1l42.6 24.6c4.9 2.8 11 1.9 14.8-2.3 24.7-26.7 43.6-58.9 54.7-94.6 1.5-5.5-.7-11.3-5.6-14.1zM256 336c-44.1 0-80-35.9-80-80s35.9-80 80-80 80 35.9 80 80-35.9 80-80 80z" />
    </Icon>
);

export const FaUserAlt = (props) => (
    <Icon viewBox="0 0 512 512" {...props}>
        <path d="M256 288c79.5 0 144-64.5 144-144S335.5 0 256 0 112 64.5 112 144s64.5 144 144 144zm128 32h-55.1c-22.2 10.2-46.9 16-72.9 16s-50.6-5.8-72.9-16H128C57.3 320 0 377.3 0 448v16c0 26.5 21.5 48 48 48h416c26.5 0 48-21.5 48-48v-16c0-70.7-57.3-128-128-128z" />
    </Icon>
);
