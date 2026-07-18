package com.example.docs;

/**
 * Stores a user profile used by the documentation fixture.
 *
 * @author HIA
 * @since 0.1.0
 */
public class UserProfile {
  /** Public display name. */
  public final String name;

  /**
   * Creates a profile.
   *
   * @param name public display name
   */
  public UserProfile(String name) {
    this.name = name;
  }

  /**
   * Returns the public display name.
   *
   * @return public display name
   */
  public String name() {
    return name;
  }
}
