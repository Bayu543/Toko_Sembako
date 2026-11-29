import React from 'react';

export default function MulyonoSackLogo({ size = 40 }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: 6,
        background: '#1f6b3a',
        border: '1px solid #d4ad3c',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <svg
        width={size * 0.68}
        height={size * 0.68}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M22 12C24 15 27 17 32 17C37 17 40 15 42 12L38 19H26L22 12Z"
          fill="#f8fafc"
        />
        <rect x="24" y="18" width="16" height="4" rx="2" fill="#e6c35c" />
        <path
          d="M24 21H40C47 26 51 35 50 46C49 52 44 55 32 55C20 55 15 52 14 46C13 35 17 26 24 21Z"
          fill="#ffffff"
          stroke="#e6c35c"
          strokeWidth="2"
        />
        <text
          x="32"
          y="44"
          textAnchor="middle"
          fill="#1f6b3a"
          fontFamily="Georgia, serif"
          fontWeight="700"
          fontSize="20"
        >
          M
        </text>
      </svg>
    </div>
  );
}
