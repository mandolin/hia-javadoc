package com.example.docs;

/**
 * Renders user profile data for a JavaDoc fixture.
 *
 * @since 0.1.0
 */
public class ProfileService {
  /** Creates a profile service. */
  public ProfileService() {
  }

  /**
   * Returns a formatted display name.
   *
   * @param profile profile data
   * @return formatted display name
   * @throws IllegalArgumentException when profile is missing
   */
  public String displayName(UserProfile profile) {
    if (profile == null) {
      throw new IllegalArgumentException("profile is required");
    }
    return profile.name();
  }
}
