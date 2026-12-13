export default `
#ifdef BLEND_TINT_BY_BASE_ALPHA
	vec3 tintedColor = albedo * g_DiffuseModulation.rgb;
	tintedColor = mix(tintedColor, g_DiffuseModulation.rgb, uBlendTintColorOverBase);
	// TODO: figure out why we have to decode the alpha channel
	// without that Scrooge McCrocket paint doesn't work properly
	albedo = mix(albedo, tintedColor, pow(texelColor.a, 1./2.2));
#else
	albedo = albedo * g_DiffuseModulation.rgb;
#endif
`;
